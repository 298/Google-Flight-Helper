(function (root) {
  'use strict';

  const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

  function utf8Encode(str) {
    if (textEncoder) return textEncoder.encode(str);
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'utf8'));
    throw new Error('No UTF-8 encoder available');
  }

  function utf8Decode(bytes) {
    if (textDecoder) return textDecoder.decode(bytes);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('utf8');
    throw new Error('No UTF-8 decoder available');
  }

  function base64UrlToBytes(str) {
    if (typeof str !== 'string' || !str) return new Uint8Array(0);
    const std = str.replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (std.length % 4)) % 4);
    const b64 = std + pad;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    throw new Error('No base64 decoder available');
  }

  function bytesToBase64Url(bytes) {
    let b64;
    if (typeof btoa === 'function') {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 1) {
        bin += String.fromCharCode(bytes[i]);
      }
      b64 = btoa(bin);
    } else if (typeof Buffer !== 'undefined') {
      b64 = Buffer.from(bytes).toString('base64');
    } else {
      throw new Error('No base64 encoder available');
    }
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function decodeVarint(bytes, startOffset) {
    let offset = startOffset;
    let value = 0n;
    let shift = 0n;
    while (offset < bytes.length) {
      const b = BigInt(bytes[offset]);
      offset += 1;
      value |= (b & 0x7fn) << shift;
      if ((b & 0x80n) === 0n) {
        return { value, nextOffset: offset };
      }
      shift += 7n;
    }
    throw new Error('Truncated protobuf varint');
  }

  function encodeVarint(val) {
    let v = typeof val === 'bigint' ? val : BigInt(val);
    if (v < 0n) v = BigInt.asUintN(64, v);
    const out = [];
    while (true) {
      const byte = Number(v & 0x7fn);
      v >>= 7n;
      if (v === 0n) {
        out.push(byte);
        break;
      }
      out.push(byte | 0x80);
    }
    return new Uint8Array(out);
  }

  function concatBytes(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  function decodeFields(bytes) {
    const fields = [];
    let offset = 0;
    while (offset < bytes.length) {
      const start = offset;
      const tagRes = decodeVarint(bytes, offset);
      offset = tagRes.nextOffset;
      const fieldNumber = Number(tagRes.value >> 3n);
      const wireType = Number(tagRes.value & 7n);

      if (wireType === 0) {
        const valRes = decodeVarint(bytes, offset);
        offset = valRes.nextOffset;
        fields.push({
          fieldNumber,
          wireType,
          varintVal: valRes.value,
          rawBytes: bytes.slice(start, offset),
          dirty: false
        });
      } else if (wireType === 1) {
        if (offset + 8 > bytes.length) throw new Error('Truncated 64-bit field');
        offset += 8;
        fields.push({
          fieldNumber,
          wireType,
          rawBytes: bytes.slice(start, offset),
          dirty: false
        });
      } else if (wireType === 2) {
        const lenRes = decodeVarint(bytes, offset);
        offset = lenRes.nextOffset;
        const len = Number(lenRes.value);
        if (offset + len > bytes.length) throw new Error('Truncated length-delimited field');
        const payload = bytes.slice(offset, offset + len);
        offset += len;
        fields.push({
          fieldNumber,
          wireType,
          payload,
          rawBytes: bytes.slice(start, offset),
          dirty: false
        });
      } else if (wireType === 5) {
        if (offset + 4 > bytes.length) throw new Error('Truncated 32-bit field');
        offset += 4;
        fields.push({
          fieldNumber,
          wireType,
          rawBytes: bytes.slice(start, offset),
          dirty: false
        });
      } else {
        throw new Error(`Unsupported protobuf wireType: ${wireType}`);
      }
    }
    return fields;
  }

  function encodeFields(fields) {
    const chunks = [];
    for (const f of fields) {
      if (!f.dirty && f.rawBytes) {
        chunks.push(f.rawBytes);
        continue;
      }
      const tagBytes = encodeVarint((BigInt(f.fieldNumber) << 3n) | BigInt(f.wireType));
      if (f.wireType === 0) {
        chunks.push(tagBytes, encodeVarint(f.varintVal));
      } else if (f.wireType === 2) {
        const payload = f.payload || new Uint8Array(0);
        chunks.push(tagBytes, encodeVarint(BigInt(payload.length)), payload);
      } else if (f.rawBytes) {
        chunks.push(f.rawBytes);
      }
    }
    return concatBytes(chunks);
  }

  function decodeLocationMessage(bytes) {
    const fields = decodeFields(bytes);
    let type = 1;
    let code = '';
    for (const f of fields) {
      if (f.fieldNumber === 1 && f.wireType === 0) {
        type = Number(f.varintVal);
      } else if (f.fieldNumber === 2 && f.wireType === 2) {
        code = utf8Decode(f.payload).trim();
      }
    }
    return { type, code };
  }

  function encodeLocationMessage(loc) {
    const type = Number(loc.type) || 1;
    const codeBytes = utf8Encode(String(loc.code || '').trim());
    return encodeFields([
      { fieldNumber: 1, wireType: 0, varintVal: BigInt(type), dirty: true },
      { fieldNumber: 2, wireType: 2, payload: codeBytes, dirty: true }
    ]);
  }

  function extractLegLocations(legFields) {
    const origins = [];
    const destinations = [];
    for (const f of legFields) {
      if (f.wireType !== 2) continue;
      if (f.fieldNumber === 13) {
        const loc = decodeLocationMessage(f.payload);
        if (loc.code) origins.push(loc);
      } else if (f.fieldNumber === 14) {
        const loc = decodeLocationMessage(f.payload);
        if (loc.code) destinations.push(loc);
      }
    }
    return { origins, destinations };
  }

  function parseTfsLocations(tfsStr) {
    if (!tfsStr) return null;
    try {
      const rootBytes = base64UrlToBytes(tfsStr);
      const rootFields = decodeFields(rootBytes);
      const tripTypeField = rootFields.find((f) => f.fieldNumber === 19 && f.wireType === 0);
      const tripType = tripTypeField ? Number(tripTypeField.varintVal) : 2;
      const legs = [];

      for (const f of rootFields) {
        if (f.fieldNumber === 3 && f.wireType === 2) {
          const legFields = decodeFields(f.payload);
          legs.push(extractLegLocations(legFields));
        }
      }

      if (legs.length === 0) return null;
      return {
        tripType,
        legs,
        primaryOrigins: legs[0].origins,
        primaryDestinations: legs[0].destinations
      };
    } catch (_) {
      return null;
    }
  }

  function insertLocationField(legFields, fieldNumber, location, maxPerSide = 5) {
    const key = `${Number(location.type) || 1}|${String(location.code || '').trim()}`;
    const existing = [];
    let lastTargetIdx = -1;

    legFields.forEach((f, idx) => {
      if (f.fieldNumber === fieldNumber && f.wireType === 2) {
        const loc = decodeLocationMessage(f.payload);
        if (loc.code) existing.push(`${loc.type}|${loc.code}`);
        lastTargetIdx = idx;
      }
    });

    if (existing.includes(key)) {
      return { ok: false, reason: 'duplicate' };
    }
    if (existing.length >= maxPerSide) {
      return { ok: false, reason: 'limit_reached', max: maxPerSide };
    }

    const newField = {
      fieldNumber,
      wireType: 2,
      payload: encodeLocationMessage(location),
      dirty: true
    };
    const nextFields = legFields.slice();
    const insertAt = lastTargetIdx >= 0 ? lastTargetIdx + 1 : nextFields.length;
    nextFields.splice(insertAt, 0, newField);
    return { ok: true, fields: nextFields };
  }

  function appendLocationToTfs(tfsStr, kind, location, maxPerSide = 5, legIndex = 0) {
    if (!tfsStr || !location || !String(location.code || '').trim()) {
      return { ok: false, reason: 'invalid_input' };
    }
    if (kind !== 'origin' && kind !== 'destination') {
      return { ok: false, reason: 'invalid_kind' };
    }
    if (!Number.isInteger(legIndex) || legIndex < 0) {
      return { ok: false, reason: 'invalid_leg' };
    }

    try {
      const rootBytes = base64UrlToBytes(tfsStr);
      const rootFields = decodeFields(rootBytes);
      const tripTypeField = rootFields.find((f) => f.fieldNumber === 19 && f.wireType === 0);
      const tripType = tripTypeField ? Number(tripTypeField.varintVal) : 2;

      const legIndices = [];
      rootFields.forEach((f, idx) => {
        if (f.fieldNumber === 3 && f.wireType === 2) legIndices.push(idx);
      });
      if (legIndices.length === 0) {
        return { ok: false, reason: 'invalid_tfs' };
      }
      if (legIndex >= legIndices.length) {
        return { ok: false, reason: 'leg_not_ready' };
      }

      const targetFieldNum = kind === 'origin' ? 13 : 14;
      const targetLeg = rootFields[legIndices[legIndex]];
      const targetLegFields = decodeFields(targetLeg.payload);
      const targetResult = insertLocationField(targetLegFields, targetFieldNum, location, maxPerSide);
      if (!targetResult.ok) return targetResult;

      targetLeg.payload = encodeFields(targetResult.fields);
      targetLeg.dirty = true;

      // Mirror onto return leg when round-trip (tripType === 1) with 2 legs and legIndex === 0
      if (tripType === 1 && legIndices.length === 2 && legIndex === 0) {
        const leg1 = rootFields[legIndices[1]];
        const leg1Fields = decodeFields(leg1.payload);
        const mirroredFieldNum = kind === 'origin' ? 14 : 13;
        const leg1ExistingCount = leg1Fields.filter(
          (f) => f.fieldNumber === mirroredFieldNum && f.wireType === 2
        ).length;
        if (leg1ExistingCount < maxPerSide) {
          const leg1Result = insertLocationField(leg1Fields, mirroredFieldNum, location, maxPerSide);
          if (leg1Result.ok) {
            leg1.payload = encodeFields(leg1Result.fields);
            leg1.dirty = true;
          }
        }
      }

      return {
        ok: true,
        tfs: bytesToBase64Url(encodeFields(rootFields))
      };
    } catch (_) {
      return { ok: false, reason: 'decode_error' };
    }
  }

  function buildUrlWithAppendedLocation(rawUrl, kind, location, maxPerSide = 5, legIndex = 0) {
    try {
      const url = new URL(rawUrl);
      const tfs = url.searchParams.get('tfs');
      if (!tfs) return { ok: false, reason: 'missing_tfs' };
      const res = appendLocationToTfs(tfs, kind, location, maxPerSide, legIndex);
      if (!res.ok) return res;
      url.searchParams.set('tfs', res.tfs);
      return { ok: true, url: url.toString(), tfs: res.tfs };
    } catch (_) {
      return { ok: false, reason: 'invalid_url' };
    }
  }

  function decodeSegmentMessage(bytes) {
    const fields = decodeFields(bytes);
    let origin = '';
    let date = '';
    let destination = '';
    let carrier = '';
    let flightNumber = '';
    for (const f of fields) {
      if (f.wireType !== 2) continue;
      if (f.fieldNumber === 1) origin = utf8Decode(f.payload).trim();
      else if (f.fieldNumber === 2) date = utf8Decode(f.payload).trim();
      else if (f.fieldNumber === 3) destination = utf8Decode(f.payload).trim();
      else if (f.fieldNumber === 5) carrier = utf8Decode(f.payload).trim();
      else if (f.fieldNumber === 6) flightNumber = utf8Decode(f.payload).trim();
    }
    return { origin, date, destination, carrier, flightNumber };
  }

  function extractFlightSummaryFromTfs(tfsStr) {
    if (!tfsStr) return null;
    try {
      const rootBytes = base64UrlToBytes(tfsStr);
      const rootFields = decodeFields(rootBytes);
      const tripTypeField = rootFields.find((f) => f.fieldNumber === 19 && f.wireType === 0);
      const tripType = tripTypeField ? Number(tripTypeField.varintVal) : 2;

      const legs = [];
      for (const f of rootFields) {
        if (f.fieldNumber !== 3 || f.wireType !== 2) continue;
        const legFields = decodeFields(f.payload);
        const { origins, destinations } = extractLegLocations(legFields);
        const dateField = legFields.find((lf) => lf.fieldNumber === 2 && lf.wireType === 2);
        const date = dateField ? utf8Decode(dateField.payload).trim() : '';
        const segments = [];
        for (const lf of legFields) {
          if (lf.fieldNumber === 4 && lf.wireType === 2) {
            const seg = decodeSegmentMessage(lf.payload);
            if (seg.origin || seg.destination || seg.carrier) {
              segments.push(seg);
            }
          }
        }
        legs.push({ date, origins, destinations, segments });
      }

      if (legs.length === 0) return null;

      const routeParts = legs
        .map((leg) => {
          const origStr = leg.origins.map((o) => o.code).join('/');
          const destStr = leg.destinations.map((d) => d.code).join('/');
          if (origStr && destStr) return `${origStr}→${destStr}`;
          return origStr || destStr;
        })
        .filter(Boolean);

      const routeText =
        tripType === 1 && legs.length === 2 && legs[0].origins.length > 0 && legs[0].destinations.length > 0
          ? `${legs[0].origins.map((o) => o.code).join('/')}⇄${legs[0].destinations.map((d) => d.code).join('/')}`
          : routeParts.join(' · ');

      const dateParts = legs.map((l) => l.date).filter(Boolean);
      const dateText = dateParts.join(' / ');

      const flightNums = [];
      const legStops = [];
      const legStopCounts = [];
      for (const leg of legs) {
        for (const seg of leg.segments) {
          const code = `${seg.carrier || ''}${seg.flightNumber || ''}`.trim();
          if (code) flightNums.push(code);
        }
        if (leg.segments.length === 1) {
          legStops.push('直达');
          legStopCounts.push(0);
        } else if (leg.segments.length > 1) {
          legStops.push(`转机${leg.segments.length - 1}次`);
          legStopCounts.push(leg.segments.length - 1);
        }
      }

      let stopsText = '';
      if (legStops.length > 0) {
        stopsText = legStops.every((s) => s === '直达') ? '直达' : legStops.join(' / ');
      }

      const originCodes = Array.from(new Set(legs.flatMap((l) => l.origins.map((o) => o.code))));
      const destinationCodes = Array.from(new Set(legs.flatMap((l) => l.destinations.map((d) => d.code))));

      return {
        tripType,
        routeText,
        dateText,
        flightText: flightNums.join('+'),
        stopsText,
        legStopCounts,
        originCodes,
        destinationCodes
      };
    } catch (_) {
      return null;
    }
  }

  const api = {
    base64UrlToBytes,
    bytesToBase64Url,
    decodeFields,
    encodeFields,
    parseTfsLocations,
    extractFlightSummaryFromTfs,
    appendLocationToTfs,
    buildUrlWithAppendedLocation
  };

  root.GFRS_TFS = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
