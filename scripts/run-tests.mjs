import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const rootDir = process.cwd();
const outDir = path.join(rootDir, '.tmp-test');

const sourceFiles = [
  'src/constants/praktikum-config.ts',
  'src/utils/format.ts',
  'src/utils/wib.ts',
  'src/utils/lateness.ts',
  'src/utils/pagination.ts',
  'src/utils/qr-payload.ts',
  'src/utils/role.ts',
  'src/utils/spreadsheet-parser.ts',
  'tests/core.test.ts',
];

fs.rmSync(outDir, { recursive: true, force: true });

try {
  const compiledTests = [];

  for (const relFile of sourceFiles) {
    const absInput = path.join(rootDir, relFile);
    const sourceText = fs.readFileSync(absInput, 'utf8');
    const result = ts.transpileModule(sourceText, {
      fileName: absInput,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
        isolatedModules: true,
      },
      reportDiagnostics: true,
    });

    if (result.diagnostics && result.diagnostics.length > 0) {
      const msg = ts.formatDiagnosticsWithColorAndContext(result.diagnostics, {
        getCurrentDirectory: () => rootDir,
        getCanonicalFileName: (f) => f,
        getNewLine: () => '\n',
      });
      throw new Error(msg);
    }

    const outRel = relFile.replace(/\.tsx?$/, '.js');
    const absOutput = path.join(outDir, outRel);
    fs.mkdirSync(path.dirname(absOutput), { recursive: true });

    const rewritten = result.outputText.replace(
      /require\((['"])@\/([^'"]+)\1\)/g,
      (_match, quote, subPath) => {
        const targetAbs = path.join(outDir, 'src', subPath);
        let rel = path.relative(path.dirname(absOutput), targetAbs).replace(/\\/g, '/');
        if (!rel.startsWith('.')) rel = `./${rel}`;
        return `require(${quote}${rel}${quote})`;
      }
    );

    fs.writeFileSync(absOutput, rewritten, 'utf8');
    if (relFile.startsWith('tests/') && relFile.endsWith('.test.ts')) {
      compiledTests.push(absOutput);
    }
  }

  console.log('[tests] Running frontend utility tests...');
  execFileSync(process.execPath, ['--test', ...compiledTests], {
    cwd: rootDir,
    stdio: 'inherit',
  });

  console.log('[tests] Running backend functions tests...');
  const isWin = process.platform === 'win32';
  const backendRes = isWin
    ? spawnSync('cmd.exe', ['/c', 'npm', '--prefix', 'functions', 'test'], {
        cwd: rootDir,
        stdio: 'inherit',
      })
    : spawnSync('npm', ['--prefix', 'functions', 'test'], {
        cwd: rootDir,
        stdio: 'inherit',
      });

  if (backendRes.status !== 0) {
    process.exit(backendRes.status ?? 1);
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
