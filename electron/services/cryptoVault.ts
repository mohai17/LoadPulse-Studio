import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export class CryptoVault {
  private key: Buffer;

  constructor(storageDir: string) {
    fs.mkdirSync(storageDir, { recursive: true });
    const keyPath = path.join(storageDir, '.vault.key');
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      this.key = Buffer.from(hex, 'hex');
    } else {
      this.key = crypto.randomBytes(32);
      fs.writeFileSync(keyPath, this.key.toString('hex'), { mode: 0o600 });
    }
  }

  encrypt(plainText: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid encrypted secret payload');
    }
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  mask(plainText: string): string {
    if (plainText.length <= 4) return '****';
    return `${plainText.slice(0, 2)}${'*'.repeat(Math.min(8, plainText.length - 4))}${plainText.slice(-2)}`;
  }
}
