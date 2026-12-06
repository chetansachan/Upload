/**
 * Corrects client clocks for countdowns using the server's Date header.
 * The offset is serverTime - clientReceiveTime, so serverNow = clientNow + offset.
 */
export class ServerClock {
  private offsetMs = 0;

  applyDateHeader(header: string | null | undefined): void {
    if (!header) return;
    const server = Date.parse(header);
    if (!Number.isFinite(server)) return;
    this.offsetMs = server - Date.now();
  }

  now(): number {
    return Date.now() + this.offsetMs;
  }

  offset(): number {
    return this.offsetMs;
  }
}

export const serverClock = new ServerClock();
