import qrcode from 'qrcode-terminal';
import whatsapp, { type Client } from 'whatsapp-web.js';

async function withClient<T>(operation: (client: Client) => Promise<T>): Promise<T> {
  const client = new whatsapp.Client({
    authStrategy: new whatsapp.LocalAuth(),
  });
  const ready = new Promise<void>((resolve) => client.once('ready', resolve));
  const disconnected = new Promise<never>((_, reject) => {
    client.once('auth_failure', (message) =>
      reject(new Error(`WhatsApp authentication failed: ${message}`)),
    );
    client.once('disconnected', (reason) => reject(new Error(`WhatsApp disconnected: ${reason}`)));
  });

  client.on('qr', (code) => {
    console.log('Scan this QR code from WhatsApp Linked Devices.');
    qrcode.generate(code, { small: true });
  });

  const initialization = client.initialize();
  const initialized = initialization.then(() => ready);
  try {
    await Promise.race([initialized, disconnected]);
    return await Promise.race([operation(client), disconnected]);
  } finally {
    await client.destroy();
  }
}

export function listChats() {
  return withClient((client) => client.getChats());
}

export function readChatMessages(chatId: string, limit: number) {
  return withClient(async (client) => {
    const chat = await client.getChatById(chatId);
    if (!chat) throw new Error(`WhatsApp chat ${chatId} was not found.`);
    const messages = await chat.fetchMessages({ limit });
    return messages.map((message) => message.body);
  });
}
