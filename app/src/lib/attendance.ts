import { canonical, digest } from './crypto';
import type { AttestationLevel, Channel } from '../db/types';

/**
 * Content hash for an attendance record.
 *
 * This is the record's own seal (proposal §6.6), separate from the sync write
 * hash. Peer identities are included, because an A1 record with different
 * confirmers is a different fact, not the same one edited.
 */
export async function attendanceHash(input: {
  personId: string;
  sessionId: string;
  level: AttestationLevel;
  channel: Channel;
  attestedBy?: string;
  createdAt: string;
  peers?: string[];
}): Promise<string> {
  const peers = [...(input.peers ?? [])].sort();
  const d = await digest(
    canonical([
      input.personId,
      input.sessionId,
      input.level,
      input.channel,
      input.attestedBy,
      input.createdAt,
      peers.length > 0 ? peers.join(',') : undefined,
    ]),
  );
  return `${d.algo}:${d.value}`;
}
