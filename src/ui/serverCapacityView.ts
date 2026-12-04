import type { ServerCapacityStatus } from '../network/protocol';
import type { ServerStatusConnection } from '../network/serverStatusClient';

export interface ServerCapacityDomRefs {
  pill: HTMLDivElement;
  text: HTMLSpanElement;
  limitHint: HTMLParagraphElement;
  btnCreateRoom: HTMLButtonElement;
  btnJoinRoom: HTMLButtonElement;
}

/**
 * Steuert die Live-Server-Kapazitätsanzeige und die visuelle/funktionale Sperre
 * des "Online-Raum erstellen"-Buttons im Hauptmenü bei voll ausgelastetem Server.
 */
export class ServerCapacityView {
  private readonly dom: ServerCapacityDomRefs;
  private status: ServerCapacityStatus | null = null;
  private connection: ServerStatusConnection = 'offline';
  private isBusy = false;

  constructor(dom: ServerCapacityDomRefs) {
    this.dom = dom;
    this.render();
  }

  isAtCapacity(): boolean {
    return this.status !== null && this.status.activeRooms >= this.status.maxRooms;
  }

  setServerStatus(
    status: ServerCapacityStatus | null,
    connection: ServerStatusConnection
  ): void {
    this.status = status;
    this.connection = connection;
    this.render();
  }

  setBusy(isBusy: boolean): void {
    this.isBusy = isBusy;
    this.render();
  }

  private render(): void {
    const { pill, text, limitHint, btnCreateRoom, btnJoinRoom } = this.dom;
    pill.classList.remove(
      'status-available',
      'status-busy',
      'status-full',
      'status-connecting',
      'status-offline'
    );

    const atCapacity = this.isAtCapacity();

    if (this.status !== null) {
      const { activeRooms, maxRooms } = this.status;
      text.textContent = `Server-Kapazität: ${activeRooms} / ${maxRooms} Lobbys aktiv`;
      if (atCapacity) {
        pill.classList.add('status-full');
        limitHint.textContent = `Maximal ${maxRooms} Lobbys/Matches aktiv – Beitreten per Raum-Code weiterhin möglich`;
        limitHint.classList.remove('hidden');
      } else {
        pill.classList.add(activeRooms > 0 ? 'status-busy' : 'status-available');
        limitHint.classList.add('hidden');
      }
    } else if (this.connection === 'connecting') {
      pill.classList.add('status-connecting');
      text.textContent = 'Server-Kapazität: Verbinde...';
      limitHint.classList.add('hidden');
    } else {
      pill.classList.add('status-offline');
      text.textContent = 'Server-Kapazität: Server nicht erreichbar';
      limitHint.classList.add('hidden');
    }

    btnCreateRoom.disabled = this.isBusy || atCapacity;
    btnCreateRoom.classList.toggle('at-capacity', atCapacity && !this.isBusy);
    btnCreateRoom.textContent = this.isBusy ? 'Verbinde...' : 'Online-Raum erstellen';
    btnJoinRoom.disabled = this.isBusy;
  }
}
