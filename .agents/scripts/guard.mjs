import fs from 'node:fs';

const raw = fs.readFileSync(0, 'utf8').trim();
if (!raw) {
    console.log(JSON.stringify({ decision: 'allow' }));
    process.exit(0);
}

let payload;
try {
    payload = JSON.parse(raw);
} catch {
    console.log(JSON.stringify({ decision: 'allow' }));
    process.exit(0);
}

const toolName = payload.toolName || payload.toolCall?.name || '';
const args = payload.toolCall?.args || payload.args || {};

function deny(reason) {
    console.log(JSON.stringify({ decision: 'deny', reason }));
    process.exit(0);
}

// 1. Block dangerous shell commands
if (toolName === 'run_command') {
    const cmd = String(args.CommandLine || '');
    if (/rm\s+-rf\s+\/|curl\s+.*\|\s*sh/i.test(cmd)) {
        deny('Blocked destructive shell command.');
    }
}

// 2. Block Electron security & SmartSpectra red flags in written/edited code
if (toolName === 'write_file' || toolName === 'edit_file') {
    const editChunks = Array.isArray(args.Edits)
        ? args.Edits.map((edit) => String(edit?.Replacement || ''))
        : [];
    const text = [args.Content, args.Replacement, ...editChunks].filter(Boolean).join('\n');
    const normPath = String(args.Path || '').replace(/\\/g, '/');

    // Don't block edits to our own rules/docs/guard script
    const isCustomizationFile =
        normPath.includes('/.agents/') ||
        normPath.startsWith('.agents/') ||
        normPath.endsWith('/AGENTS.md') ||
        normPath === 'AGENTS.md';

    if (!isCustomizationFile) {
        const forbidden = [
            { re: /nodeIntegration\s*:\s*true/, msg: 'Electron security red flag: nodeIntegration: true is banned.' },
            { re: /contextIsolation\s*:\s*false/, msg: 'Electron security red flag: contextIsolation: false is banned.' },
            { re: /@electron\/remote/, msg: 'Deprecated/unsafe API: @electron/remote is banned.' },
            { re: /MetricType\.(APNEA|BREATHING_AMPLITUDE|RESPIRATORY_LINE_LENGTH|BASELINE|INHALE_EXHALE_RATIO)/, msg: 'SmartSpectra silent failure: requested an unavailable MetricType that causes kConfigurationFailed.' },
        ];

        for (const rule of forbidden) {
            if (rule.re.test(text)) deny(rule.msg);
        }
    }
}

console.log(JSON.stringify({ decision: 'allow' }));
