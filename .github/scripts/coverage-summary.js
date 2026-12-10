// Writes a coverage table to the GitHub Actions job summary (the run's page),
// so coverage is visible without opening the logs.
// Usage: node coverage-summary.js "<title>" <path to coverage-summary.json>
// Outside GitHub Actions (no GITHUB_STEP_SUMMARY) it prints the table instead.
const fs = require('fs');

const [title, file] = process.argv.slice(2);
const output = (text) => {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  else process.stdout.write(text);
};

if (!title || !file) {
  console.error('Usage: node coverage-summary.js "<title>" <coverage-summary.json>');
  process.exit(1);
}

if (!fs.existsSync(file)) {
  // Tests failed before writing coverage. The test step already failed the job,
  // so only note it here instead of failing a second time.
  output(`### ${title}\n\nNo coverage report (${file} not found).\n\n`);
  process.exit(0);
}

const { total } = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = ['lines', 'statements', 'functions', 'branches'].map((key) => {
  const { pct, covered, total: count } = total[key];
  return `| ${key[0].toUpperCase() + key.slice(1)} | ${pct}% | ${covered} / ${count} |`;
});

output([`### ${title}`, '', '| Metric | Coverage | Covered |', '| --- | ---: | ---: |', ...rows, '', ''].join('\n'));
