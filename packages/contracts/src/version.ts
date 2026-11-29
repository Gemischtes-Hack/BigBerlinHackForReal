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
      `${documentLabel} cannot be read: the data has no recognisable format.`,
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
      `${documentLabel} cannot be read: expected the format “${supported.schema}”, found ${schema === null ? 'no format' : `“${schema}”`}.`,
    );
  }
  if (rawVersion === undefined || rawVersion === null) {
    return fail(
      'missing_version',
      found,
      `${documentLabel} cannot be read: the data names no schema version.`,
    );
  }

  const foundParts = schemaVersion === null ? null : SEMVER.exec(schemaVersion);
  const supportedParts = SEMVER.exec(supported.schemaVersion);
  if (supportedParts === null) throw new Error(`Supported schemaVersion is not semver: ${supported.schemaVersion}`);
  if (schemaVersion === null || foundParts === null) {
    return fail(
      'malformed_version',
      found,
      `${documentLabel} cannot be read: the schema version “${String(rawVersion)}” is not readable.`,
    );
  }

  const supportedMajor = Number(supportedParts[1]);
  const foundMajor = Number(foundParts[1]);
  const readable = `This app reads version ${supportedMajor}.x`;
  if (foundMajor > supportedMajor) {
    return fail(
      'newer_major',
      found,
      `${documentLabel} was saved with schema version ${schemaVersion}. ${readable}. Please update the app.`,
    );
  }
  if (foundMajor < supportedMajor) {
    return fail(
      'older_major',
      found,
      `${documentLabel} was saved with schema version ${schemaVersion}. ${readable}. Please save it again.`,
    );
  }

  const notices: VersionNotice[] = [];
  if (Number(foundParts[2]) > Number(supportedParts[2])) {
    notices.push({
      code: 'newer_minor',
      found: { schema, schemaVersion },
      supported,
      explanation: `${documentLabel} uses schema version ${schemaVersion}, this app knows ${supported.schemaVersion}. Newer details are not shown.`,
    });
  }
  return { compatible: true, notices };
}
