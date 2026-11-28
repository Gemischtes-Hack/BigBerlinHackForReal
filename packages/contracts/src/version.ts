export const TOUR_SCHEMA = 'wander.tour';
/**
 * 1.1.0 added the optional `pois` list. Readers of 1.x accept every 1.x
 * document: 1.0 documents simply carry no places, and a 1.0 reader drops them.
 */
export const TOUR_SCHEMA_VERSION = '1.1.0';
export const PACK_MANIFEST_SCHEMA = 'wander.pack-manifest';
export const PACK_MANIFEST_SCHEMA_VERSION = '1.0.0';

export interface SchemaIdentity {
  schema: string;
  schemaVersion: string;
}

export interface FoundIdentity {
  schema: string | null;
  schemaVersion: string | null;
}

export type IncompatibilityCode =
  | 'not_an_object'
  | 'wrong_schema'
  | 'missing_version'
  | 'malformed_version'
  | 'newer_major'
  | 'older_major';

/** Why a document cannot be read at all. `explanation` is German and can be shown to the hiker. */
export interface Incompatibility {
  code: IncompatibilityCode;
  found: FoundIdentity;
  supported: SchemaIdentity;
  explanation: string;
}

/** The document was read, but something about its version deserves a note. */
export interface VersionNotice {
  code: 'newer_minor';
  found: SchemaIdentity;
  supported: SchemaIdentity;
  explanation: string;
}

export type VersionCheck =
  | { compatible: true; notices: VersionNotice[] }
  | { compatible: false; incompatibility: Incompatibility };

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * Compatibility rule: the major version must match. A newer minor version is
 * read with a notice, and fields this reader does not know are ignored.
 *
 * @param documentLabel German noun phrase used in explanations, e.g. "Diese Tour".
 */
export function checkVersion(input: unknown, supported: SchemaIdentity, documentLabel: string): VersionCheck {
  const fail = (code: IncompatibilityCode, found: FoundIdentity, explanation: string): VersionCheck => ({
    compatible: false,
    incompatibility: { code, found, supported, explanation },
  });

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail(
      'not_an_object',
      { schema: null, schemaVersion: null },
      `${documentLabel} kann nicht gelesen werden: Die Daten haben kein erkennbares Format.`,
    );
  }

  const record = input as Record<string, unknown>;
  const schema = typeof record['schema'] === 'string' ? record['schema'] : null;
  const rawVersion = record['schemaVersion'];
  const schemaVersion = typeof rawVersion === 'string' ? rawVersion : null;
  const found: FoundIdentity = { schema, schemaVersion };

  if (schema !== supported.schema) {
    return fail(
      'wrong_schema',
      found,
      `${documentLabel} kann nicht gelesen werden: Erwartet wurde das Format „${supported.schema}“, gefunden wurde ${schema === null ? 'keine Formatangabe' : `„${schema}“`}.`,
    );
  }
  if (rawVersion === undefined || rawVersion === null) {
    return fail(
      'missing_version',
      found,
      `${documentLabel} kann nicht gelesen werden: Die Daten nennen keine Schema-Version.`,
    );
  }

  const foundParts = schemaVersion === null ? null : SEMVER.exec(schemaVersion);
  const supportedParts = SEMVER.exec(supported.schemaVersion);
  if (supportedParts === null) throw new Error(`Supported schemaVersion is not semver: ${supported.schemaVersion}`);
  if (schemaVersion === null || foundParts === null) {
    return fail(
      'malformed_version',
      found,
      `${documentLabel} kann nicht gelesen werden: Die Schema-Version „${String(rawVersion)}“ ist nicht lesbar.`,
    );
  }

  const supportedMajor = Number(supportedParts[1]);
  const foundMajor = Number(foundParts[1]);
  const readable = `Diese App liest Version ${supportedMajor}.x`;
  if (foundMajor > supportedMajor) {
    return fail(
      'newer_major',
      found,
      `${documentLabel} wurde mit Schema-Version ${schemaVersion} gespeichert. ${readable}. Bitte die App aktualisieren.`,
    );
  }
  if (foundMajor < supportedMajor) {
    return fail(
      'older_major',
      found,
      `${documentLabel} wurde mit Schema-Version ${schemaVersion} gespeichert. ${readable}. Bitte neu speichern.`,
    );
  }

  const notices: VersionNotice[] = [];
  if (Number(foundParts[2]) > Number(supportedParts[2])) {
    notices.push({
      code: 'newer_minor',
      found: { schema, schemaVersion },
      supported,
      explanation: `${documentLabel} nutzt Schema-Version ${schemaVersion}, diese App kennt ${supported.schemaVersion}. Neuere Angaben werden nicht angezeigt.`,
    });
  }
  return { compatible: true, notices };
}
