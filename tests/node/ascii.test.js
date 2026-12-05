// Classic Max [js]/[jsui] reads its source as ASCII: any other character in code shows up garbled in the device.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('Max js scripts are pure ASCII (classic [js] garbles anything else)', () => {
    const dir = path.join(__dirname, '..', '..', 'device');
    for (const file of fs.readdirSync(dir).filter((f) => /^syntrx_(?!node).*\.js$/.test(f))) {
        const code = fs.readFileSync(path.join(dir, file), 'utf8').split('\n')
            .map((line) => line.replace(/\/\/.*$/, ''));     // comments are never shown
        code.forEach((line, i) => assert.ok(/^[\x00-\x7F]*$/.test(line), `${file}:${i + 1} has a non-ASCII character in code`));
    }
});
