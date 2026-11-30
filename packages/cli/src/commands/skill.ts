import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Command } from 'commander';
import {
  importSkillPackage,
  exportSkillPackage,
  detectSkillPackageFormat,
  formatLabel,
  SUPPORTED_EXTERNAL_FORMATS,
  createDefaultSkillRegistry,
  type ExternalSkillFormat,
  type SkillImportResult,
  type SkillExportResult,
} from '@markus/core';
import { setGlobalJson, table, detail, success, fail } from '../output.js';

const MARKUS_SKILLS_DIR = join(homedir(), '.markus', 'skills');

function resolveSkillDir(name: string): string | undefined {
  const candidates = [
    join(MARKUS_SKILLS_DIR, name),
    join(process.cwd(), 'templates', 'skills', name),
    process.env['MARKUS_TEMPLATES_DIR'] ? join(process.env['MARKUS_TEMPLATES_DIR'], 'skills', name) : '',
  ].filter(Boolean);
  return candidates.find(c => existsSync(c));
}

export function registerSkillCommands(program: Command): void {
  const skill = program
    .command('skill')
    .description('Skill ecosystem management — list, import, and export external skill packages');

  // ── list ─────────────────────────────────────────────────────────────────
  skill
    .command('list')
    .description('List installed skills')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      setGlobalJson(!!opts.json);
      try {
        const registry = await createDefaultSkillRegistry();
        const rows = registry.list().map(s => ({
          name: s.name,
          version: s.version,
          category: s.category,
          builtIn: s.builtIn ? 'yes' : '',
          mcp: s.mcpServers && Object.keys(s.mcpServers).length > 0 ? 'yes' : '',
          description: (s.description ?? '').slice(0, 60),
        }));
        if (rows.length === 0) {
          success('No installed skills found. Use `markus skill import <path>` to import one.', []);
          return;
        }
        table(rows, [
          { key: 'name', header: 'Name', width: 24 },
          { key: 'version', header: 'Version' },
          { key: 'category', header: 'Category' },
          { key: 'builtIn', header: 'Built-in' },
          { key: 'mcp', header: 'MCP' },
          { key: 'description', header: 'Description' },
        ], { title: `Installed Skills (${rows.length})` });
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    });

  // ── import ────────────────────────────────────────────────────────────────
  skill
    .command('import')
    .description('Import an external skill package and normalize it to native format (skill.json + SKILL.md)')
    .argument('<path>', 'Path to external skill directory or SKILL.md file')
    .option('--name <name>', 'Override skill name (kebab-case)')
    .option('--to <dir>', 'Target directory (default: ~/.markus/skills/<name>)')
    .option('--force', 'Overwrite existing target directory')
    .option('--json', 'Output as JSON')
    .action((path: string, opts: { name?: string; to?: string; force?: boolean; json?: boolean }) => {
      setGlobalJson(!!opts.json);
      try {
        const format = detectSkillPackageFormat(path);
        const result: SkillImportResult = importSkillPackage(path, {
          name: opts.name,
          targetDir: opts.to,
          force: opts.force,
        });
        if (!opts.json) {
          success(`✓ Imported (${formatLabel(format)}) → ${result.name}@${result.version} @ ${result.path}`);
          if (result.warnings.length > 0) {
            for (const w of result.warnings) console.log(`  ⚠ ${w}`);
          }
          console.log(`  Files written: ${result.filesWritten.join(', ')}`);
          console.log('  Activate in agent chat via discover_tools({ name: ["' + result.name + '"] }), or run `markus skill list`.');
        } else {
          detail(result as unknown as Record<string, unknown>);
        }
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    });

  // ── export ────────────────────────────────────────────────────────────────
  skill
    .command('export')
    .description('Export a skill to an external ecosystem format (skills.sh / SkillHub / OpenClaw / SOUL.md / AgentScope / MCP)')
    .argument('<name>', 'Skill name (searched in ~/.markus/skills and templates/skills)')
    .option('--from <dir>', 'Specify skill directory directly, skipping name lookup')
    .option('--format <format>', `Target format: ${SUPPORTED_EXTERNAL_FORMATS.join(' | ')}`, 'claude')
    .option('--out <dir>', 'Output directory (default: current directory)')
    .option('--overwrite', 'Overwrite existing output files')
    .option('--json', 'Output as JSON')
    .action((name: string, opts: { from?: string; format?: string; out?: string; overwrite?: boolean; json?: boolean }) => {
      setGlobalJson(!!opts.json);
      const format = (opts.format ?? 'claude') as ExternalSkillFormat;
      if (format !== 'claude' && !(SUPPORTED_EXTERNAL_FORMATS as string[]).includes(format)) {
        fail(`Unsupported export format: ${opts.format}. Available: ${SUPPORTED_EXTERNAL_FORMATS.join(', ')}`);
        return;
      }
      const sourceDir = opts.from ?? resolveSkillDir(name);
      if (!sourceDir) {
        fail(`Skill "${name}" not found (searched ~/.markus/skills and templates/skills). Use --from <dir> to specify a directory.`);
        return;
      }
      try {
        const result: SkillExportResult = exportSkillPackage(sourceDir, format as Exclude<ExternalSkillFormat, 'markus'>, {
          outDir: opts.out,
          overwrite: opts.overwrite,
        });
        if (!opts.json) {
          success(`✓ Exported as ${formatLabel(format)}`);
          console.log(`  Skill: ${result.name}`);
          console.log(`  Output: ${result.path}`);
          console.log(`  Files: ${result.filesWritten.join(', ')}`);
        } else {
          detail(result as unknown as Record<string, unknown>);
        }
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    });

  // ── formats ───────────────────────────────────────────────────────────────
  skill
    .command('formats')
    .description('List supported skill ecosystem formats and detection rules')
    .action(() => {
      console.log('Supported skill ecosystem formats (auto-detected on import, use --format on export):');
      for (const f of SUPPORTED_EXTERNAL_FORMATS) {
        console.log(`  ${f.padEnd(12)} ${formatLabel(f)}`);
      }
      console.log('\nImport detection priority (directory markers):');
      console.log('  skill.json                      → Native format');
      console.log('  mcp.json/.mcp.json              → Generic MCP-server skill');
      console.log('  SOUL.md                         → OpenClaw SOUL.md');
      console.log('  config.json5/AGENTS.md/skills/  → OpenClaw');
      console.log('  SKILL.md (frontmatter)          → Claude Code / skills.sh / SkillHub');
      console.log('  skills/ subdirectory            → SkillHub multi-skill pack');
      console.log('  @tool script + README           → AgentScope tool script skill');
    });
}