import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { createMailTransport } from './mail.service.js';

describe('createMailTransport', () => {
  it('never sends the login in the clear in production', async () => {
    const received: string[] = [];
    // A mail server that offers no encryption, as after an attacker removed STARTTLS.
    const server = createServer((socket) => {
      socket.write('220 test\r\n');
      socket.on('data', (data) => {
        const line = data.toString();
        received.push(line);
        socket.write(line.startsWith('EHLO') ? '250-test\r\n250 AUTH PLAIN\r\n' : '502 no\r\n');
      });
      socket.on('error', () => undefined);
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const transport = createMailTransport({
      SMTP_URL: `smtp://user:hunter2@127.0.0.1:${port}`,
      NODE_ENV: 'production',
    });
    await expect(
      transport.sendMail({ from: 'a@test.example', to: 'b@test.example', text: 'x' }),
    ).rejects.toThrow();
    transport.close();
    server.close();
    expect(received.join('')).toContain('EHLO');
    expect(received.join('')).not.toContain('AUTH');
  });
});
