// The names of Node's file system functions that read and that write.

export const FS_READS = new Set(['readFile', 'readFileSync', 'readdir', 'readdirSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'existsSync', 'access', 'accessSync', 'watch', 'createReadStream', 'opendir', 'realpath', 'realpathSync'])
export const FS_WRITES = new Set(['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'unlink', 'unlinkSync', 'copyFile', 'copyFileSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'createWriteStream', 'mkdtemp', 'mkdtempSync', 'rmdir', 'rmdirSync', 'truncate', 'cp', 'cpSync'])
