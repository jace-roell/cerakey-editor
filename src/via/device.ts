import type { Definition } from "./definition";

export interface ViaPort {
  exchange(bytes: number[]): Promise<Uint8Array>;
}

export function viaFilter(board: Definition): HIDDeviceFilter {
  return { vendorId: board.vendorId, productId: board.productId, usagePage: 0xff60, usage: 0x61 };
}

export function matchesVia(d: HIDDevice, board: Definition): boolean {
  return d.vendorId === board.vendorId && d.productId === board.productId &&
    d.collections.some(c => c.usagePage === 0xff60 && c.usage === 0x61);
}

export interface ViaConnection extends ViaPort {
  readonly hid?: HIDDevice;
  readonly simulated?: boolean;
  close(): Promise<void>;
  open(): Promise<void>;
}

export class ViaDevice implements ViaConnection {
  private pending = false;
  constructor(readonly hid: HIDDevice) {}

  async close() { if (this.hid.opened) await this.hid.close(); }
  async open() { if (!this.hid.opened) await this.hid.open(); }

  static async choose(board: Definition): Promise<ViaDevice> {
    if (!navigator.hid) throw Error("USB access requires Chrome or Edge on localhost or HTTPS.");
    const devices = await navigator.hid.requestDevice({ filters: [viaFilter(board)] });
    const hid = devices.find(d => matchesVia(d, board));
    if (!hid) throw Error("Select the keyboard that matches the open definition.");
    await hid.open();
    return new ViaDevice(hid);
  }

  async exchange(bytes: number[]): Promise<Uint8Array> {
    if (this.pending || !this.hid.opened) throw Error("Keyboard busy or disconnected.");
    this.pending = true;
    try {
      const packet = new Uint8Array(32);
      packet.set(bytes);
      return await new Promise<Uint8Array>((resolve, reject) => {
        const input = (event: HIDInputReportEvent) => {
          if (event.reportId !== 0 || event.data.byteLength !== 32) return;
          clean();
          resolve(new Uint8Array(event.data.buffer, event.data.byteOffset, 32).slice());
        };
        const clean = () => {
          clearTimeout(timer);
          this.hid.removeEventListener("inputreport", input);
        };
        const timer = setTimeout(() => { clean(); reject(Error("VIA reply timed out.")); }, 1200);
        this.hid.addEventListener("inputreport", input);
        this.hid.sendReport(0, packet).catch(error => { clean(); reject(error); });
      });
    } finally {
      this.pending = false;
    }
  }
}
