import assert from 'node:assert/strict';
import { test } from 'node:test';
import qrcode from 'qrcode-generator';
import { cameraProblem, readPixels } from '../src/app/scanner.ts';

/** A code as the camera sees it: each module `size` pixels, light border; `dark`: light on dark. */
function picture(text: string, size: number, dark = false) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const side = (count + 8) * size;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const [row, column] = [Math.floor(y / size) - 4, Math.floor(x / size) - 4];
      const on = row >= 0 && column >= 0 && row < count && column < count && code.isDark(row, column);
      data.fill(on !== dark ? 20 : 235, (y * side + x) * 4, (y * side + x) * 4 + 3);
      data[(y * side + x) * 4 + 3] = 255;
    }
  }
  return { data, width: side, height: side };
}

test('scanner: reads an address, a payment link and a long WalletConnect link, also light on dark', () => {
  const texts = [
    '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    'ethereum:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913@8453/transfer?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&uint256=1500000',
    `wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?expiryTimestamp=1798120000&relay-protocol=irn&symKey=${'5'.repeat(64)}`,
  ];
  for (const text of texts) {
    assert.equal(readPixels(picture(text, 6)), text);
    assert.equal(readPixels(picture(text, 6, true)), text, 'hell auf dunkel');
  }
  assert.equal(readPixels({ data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 }), undefined);
});

test('scanner: says why the camera does not open', () => {
  assert.match(cameraProblem({ name: 'NotAllowedError' }), /nicht erlaubt/);
  assert.match(cameraProblem({ name: 'NotFoundError' }), /keine Kamera/);
  assert.match(cameraProblem({ name: 'NotReadableError' }), /belegt/);
  assert.match(cameraProblem(undefined), /nicht öffnen/);
});
