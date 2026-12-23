/** Lo que se usa de Web Serial: TypeScript no lo trae. */
interface OpcionesPuertoSerie {
  baudRate: number;
  dataBits?: 7 | 8;
  parity?: "none" | "even" | "odd";
  stopBits?: 1 | 2;
}

interface PuertoSerie {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(opciones: OpcionesPuertoSerie): Promise<void>;
  close(): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
}

interface Serial {
  /** Solo desde un clic del usuario. */
  requestPort(): Promise<PuertoSerie>;
  getPorts(): Promise<PuertoSerie[]>;
}

interface Navigator {
  readonly serial?: Serial;
}
