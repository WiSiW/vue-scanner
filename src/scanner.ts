import * as glob from 'glob';
import * as path from 'path';
import { FileTreeResult } from './types';

export function scanProject(root: string): FileTreeResult {
  const pattern = path.posix.join(root.replace(/\\/g, '/'), '**/*.vue');
  const files = glob.sync(pattern, { absolute: true });
  return { files };
}
