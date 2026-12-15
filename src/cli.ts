import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeRepository, VERSION } from './core/analyze.js';
import { sanitizeTerminalLine } from './core/terminal.js';
import { renderReport, type ReportFormat } from './reporters/index.js';

interface CliOptions {
  root: string;
  demo: boolean;
  format: ReportFormat;
  output?: string;
  stdout: boolean;
  useGitignore: boolean;
  include: string[];
  exclude: string[];
  impact: string[];
  maxFiles: number;
  title?: string;
  open: boolean;
  quiet: boolean;
  help: boolean;
  version: boolean;
}

const HELP = `
ArchLens ${VERSION} — local-first repository intelligence

Usage
  archlens [path] [options]

Options
      --demo             Map the bundled sample instead of a local repository
  -f, --format <type>    html (default), json, or mermaid
  -o, --output <file>    Output path; use - for stdout
      --stdout           Write the report to stdout
      --include <glob>   Only scan matching files (repeatable)
      --exclude <glob>   Ignore matching paths (repeatable)
      --impact <path>    Trace potential importers of a changed path (repeatable)
      --no-gitignore     Do not read .gitignore files
      --max-files <n>    Safety limit (default: 20000)
      --title <text>     Custom HTML report title
      --open             Open the generated HTML report
  -q, --quiet            Suppress progress and summary
  -h, --help             Show this help
  -v, --version          Show the version

Examples
  archlens --demo
  archlens --demo --impact pyutil/worker.py --format json --stdout
  archlens .
  archlens . --open
  archlens ./services/api --format json --stdout
  archlens . --impact src/config.ts --impact packages/core
  archlens . --exclude '**/*.test.ts' --output architecture.html
`;

function takeValue(args: readonly string[], index: number, flag: string, allowDash = false): string {
  const value = args[index + 1];
  if (!value || (value.startsWith('-') && !(allowDash && value === '-'))) throw new Error(`${flag} requires a value.`);
  return value;
}

export function parseCliArgs(args: readonly string[]): CliOptions {
  let root = '.';
  let rootSeen = false;
  let demo = false;
  let format: ReportFormat = 'html';
  let output: string | undefined;
  let stdout = false;
  let useGitignore = true;
  const include: string[] = [];
  const exclude: string[] = [];
  const impact: string[] = [];
  let maxFiles = 20_000;
  let title: string | undefined;
  let open = false;
  let quiet = false;
  let help = false;
  let version = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? '';
    if (argument === '--') {
      const remaining = args.slice(index + 1);
      if (remaining.length > 1 || rootSeen) throw new Error('Only one repository path may be provided.');
      if (remaining[0]) {
        root = remaining[0];
        rootSeen = true;
      }
      break;
    }
    if (argument === '-h' || argument === '--help') help = true;
    else if (argument === '-v' || argument === '--version') version = true;
    else if (argument === '-q' || argument === '--quiet') quiet = true;
    else if (argument === '--demo') demo = true;
    else if (argument === '--open') open = true;
    else if (argument === '--stdout') stdout = true;
    else if (argument === '--no-gitignore') useGitignore = false;
    else if (argument === '-f' || argument === '--format') {
      const value = takeValue(args, index, argument);
      if (!['html', 'json', 'mermaid'].includes(value)) throw new Error(`Unknown format "${value}". Choose html, json, or mermaid.`);
      format = value as ReportFormat;
      index += 1;
    } else if (argument === '-o' || argument === '--output') {
      output = takeValue(args, index, argument, true);
      index += 1;
    } else if (argument === '--include') {
      include.push(takeValue(args, index, argument));
      index += 1;
    } else if (argument === '--exclude') {
      exclude.push(takeValue(args, index, argument));
      index += 1;
    } else if (argument === '--impact') {
      impact.push(takeValue(args, index, argument));
      index += 1;
    } else if (argument === '--max-files') {
      const value = takeValue(args, index, argument);
      maxFiles = Number(value);
      if (!Number.isSafeInteger(maxFiles) || maxFiles < 1) throw new Error('--max-files must be a positive integer.');
      index += 1;
    } else if (argument === '--title') {
      title = takeValue(args, index, argument);
      index += 1;
    } else if (argument.startsWith('-')) {
      throw new Error(`Unknown option "${argument}". Run archlens --help for usage.`);
    } else if (rootSeen) {
      throw new Error(`Unexpected argument "${argument}". Only one repository path may be provided.`);
    } else {
      root = argument;
      rootSeen = true;
    }
  }
  if (demo) {
    if (rootSeen) throw new Error('--demo cannot be combined with a repository path.');
    root = fileURLToPath(new URL('../test/fixtures/polyglot/', import.meta.url));
    if (impact.length === 0) impact.push('src/a.ts');
  }
  if (stdout && output !== undefined && output !== '-') {
    throw new Error('--stdout cannot be combined with --output unless the output is "-".');
  }
  if (open && (stdout || output === '-')) throw new Error('--open cannot be used when the report is written to stdout.');
  if (open && format !== 'html') throw new Error('--open is only available for HTML reports.');
  const result: CliOptions = { root, demo, format, stdout, useGitignore, include, exclude, impact, maxFiles, open, quiet, help, version };
  if (output !== undefined) result.output = output;
  if (title !== undefined) result.title = title;
  return result;
}

async function openInBrowser(file: string): Promise<void> {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, [file], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function defaultOutput(format: ReportFormat, demo: boolean): string {
  if (demo) return `archlens-demo.${format === 'mermaid' ? 'mmd' : format}`;
  if (format === 'json') return 'archlens-report.json';
  if (format === 'mermaid') return 'archlens-graph.mmd';
  return 'archlens-report.html';
}

function writeWarnings(warnings: readonly string[]): void {
  for (const warning of warnings) {
    process.stderr.write(`  Warning: ${sanitizeTerminalLine(warning)}\n`);
  }
}

export async function run(args: readonly string[]): Promise<void> {
  const options = parseCliArgs(args);
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const toStdout = options.stdout || options.output === '-';
  if (!options.quiet && !toStdout) {
    const label = options.demo ? 'the bundled polyglot demo' : path.resolve(options.root);
    process.stderr.write(`◈ ArchLens scanning ${sanitizeTerminalLine(label)}\n`);
  }
  const result = await analyzeRepository({
    root: options.root,
    useGitignore: options.useGitignore,
    include: options.include,
    exclude: options.exclude,
    impact: options.impact,
    maxFiles: options.maxFiles,
  });
  const content = renderReport(result, options.format, options.title);
  if (toStdout) {
    process.stdout.write(content);
    if (!options.quiet) writeWarnings(result.warnings);
  } else {
    const outputPath = path.resolve(options.output ?? defaultOutput(options.format, options.demo));
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, content, 'utf8');
    if (!options.quiet) {
      process.stderr.write(`✓ ${result.summary.files} files · ${result.summary.dependencies} edges · ${result.summary.cycles} cycles\n`);
      if (result.impact) {
        process.stderr.write(`  Potential impact: ${result.impact.affectedFiles} importer(s) from ${result.impact.seeds.length} changed file(s)\n`);
      }
      process.stderr.write(`  Report: ${sanitizeTerminalLine(outputPath)}\n`);
      writeWarnings(result.warnings);
    }
    if (options.open) {
      try {
        await openInBrowser(outputPath);
        if (!options.quiet) process.stderr.write('  Opened in your default browser.\n');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`  Could not open the browser automatically: ${message}\n`);
      }
    }
  }
}
