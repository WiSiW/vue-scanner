import * as fs from 'fs-extra';
import * as path from 'path';
import { parseVueFile } from './vue-parser';
import { parseImports } from './import-parser';
import { parseTemplateComponents } from './template-parser';
import { ProjectAnalyzeResult } from './types';
import { resolveImportPath } from './utils';

export async function analyzeFile(
  file: string,
  root: string
): Promise<ProjectAnalyzeResult> {
  const content = await fs.readFile(file, 'utf-8');
  const { template, script, scriptSetup } = parseVueFile(content);

  const code = script + '\n' + scriptSetup;
  const importResult = parseImports(code);
  const templateResult = parseTemplateComponents(template);

  const resolvedImports = importResult.imports
    .map((imp) => resolveImportPath(imp, file, root))
    .filter((p): p is string => !!p);

  return {
    path: file,
    imports: resolvedImports,
    components: templateResult.components,
  };
}
