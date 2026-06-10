import * as path from 'path';
import * as fs from 'fs-extra';

export function resolveImportPath(
  importPath: string,
  currentFile: string,
  root: string
): string | null {
  if (importPath.startsWith('.')) {
    const dir = path.dirname(currentFile);
    const resolved = path.resolve(dir, importPath);
    const extensions = ['', '.vue', '.js', '.ts', '.jsx', '.tsx'];
    for (const ext of extensions) {
      const full = resolved + ext;
      if (fs.existsSync(full)) return full;
      if (fs.existsSync(full + '/index.vue')) return full + '/index.vue';
    }
  }

  if (importPath.startsWith('@/') || importPath.startsWith('~/')) {
    const clean = importPath.slice(2);
    const resolved = path.resolve(root, clean);
    const extensions = ['', '.vue', '.js', '.ts', '.jsx', '.tsx'];
    for (const ext of extensions) {
      const full = resolved + ext;
      if (fs.existsSync(full)) return full;
      if (fs.existsSync(full + '/index.vue')) return full + '/index.vue';
    }
  }

  if (!importPath.startsWith('.')) {
    // node_modules first layer, resolve to real path
    const nodeModulePath = path.resolve(root, 'node_modules', importPath);
    if (fs.existsSync(nodeModulePath)) {
      return nodeModulePath;
    }
  }

  return null;
}
