import type { ViaPort } from "./device";

export async function command(port: ViaPort, bytes: number[], echo = bytes.length): Promise<Uint8Array> {
  const reply = await port.exchange(bytes);
  if (reply.length !== 32 || bytes.slice(0, echo).some((b, i) => reply[i] !== b))
    throw Error("Unexpected VIA reply to command " + bytes[0] + ".");
  return reply;
}
