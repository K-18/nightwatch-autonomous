export function parseNightWatchCliArgs(argv = []) {
  const parsed = {
    dryRun: false,
    target: null,
    maxTasks: 5,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      parsed.dryRun = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (arg === '--target' && i + 1 < argv.length) {
      parsed.target = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--target=')) {
      parsed.target = arg.slice('--target='.length);
    } else if (arg === '--max-tasks' && i + 1 < argv.length) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0) parsed.maxTasks = Math.floor(n);
      i += 1;
    } else if (arg.startsWith('--max-tasks=')) {
      const n = Number(arg.slice('--max-tasks='.length));
      if (Number.isFinite(n) && n > 0) parsed.maxTasks = Math.floor(n);
    }
  }

  return parsed;
}
