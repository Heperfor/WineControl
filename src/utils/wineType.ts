import {
  Deposito,
  ElaboracionRegistro,
  EmbotelladoRegistro,
  EntradaUva,
  MarcaVino,
  MezclaComponenteItem,
  TipoEtiqueta,
  TipoVino,
} from '../types/winery';

const RED_VARIETY_HINTS = [
  'tinto',
  'tinta',
  'espadeiro',
  'souson',
  'sousón',
  'brancellao',
  'mencia',
  'mencía',
  'pedral',
  'ferron',
  'ferrón',
  'caíño tinto',
  'caiño tinto',
  'caíño longo',
  'caiño longo',
  'caíño bravo',
  'caiño bravo',
  'carabuñeira',
  'carabuneira',
  'loureira tinta',
  'gran negro',
  'tinta da zorra',
  'garnacha',
  'tintas varias',
];

export const isRedVariety = (name: string): boolean => {
  const lower = (name || '').toLowerCase();
  if (lower.includes('branco') || lower.includes('blanco')) return false;
  return RED_VARIETY_HINTS.some((hint) => lower.includes(hint));
};

export const inferTipoVinoFromVarieties = (
  varieties: Array<{ variedad: string; kg?: number; porcentaje?: number; litros?: number }>,
  hintName?: string
): TipoVino => {
  const hint = (hintName || '').toLowerCase();
  if (hint.includes('rosado')) return 'Rosado';

  if (!varieties || varieties.length === 0) {
    const normHint = hint.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (
      normHint.includes('tinto') ||
      normHint.includes('fontan') ||
      normHint.includes('palleiros') ||
      normHint.includes('seixo')
    ) {
      return 'Tinto';
    }
    return 'Blanco';
  }

  let hasRed = false;
  let hasWhite = false;
  varieties.forEach((v) => {
    const qty = v.kg ?? v.porcentaje ?? v.litros ?? 1;
    if (qty <= 0) return;
    if (isRedVariety(v.variedad)) hasRed = true;
    else hasWhite = true;
  });

  if (hasRed && hasWhite) return 'Rosado';
  if (hasRed) return 'Tinto';
  return 'Blanco';
};

export const inferTipoVinoFromMarca = (marca: MarcaVino | string): TipoVino => {
  const norm = (marca || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (norm.includes('rosado')) return 'Rosado';
  // Tintos: Fontán, Os Palleiros, O Seixo
  if (norm.includes('fontan') || norm.includes('palleiros') || norm.includes('seixo')) {
    return 'Tinto';
  }
  // Blancos: Congostras, O Roucon, Xouba
  return 'Blanco';
};

export const inferTipoEtiquetaFromMarca = (marca: string): TipoEtiqueta => {
  const norm = (marca || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (norm.includes('congostras')) return 'congostras';
  if (norm.includes('fontan')) return 'fontan';
  if (norm.includes('roucon')) return 'roucon';
  if (norm.includes('seixo')) return 'seixo';
  if (norm.includes('palleiros')) return 'palleiros';
  if (norm.includes('rosado')) return 'rosado';
  return 'xouba';
};

export const resolveEmbotelladoTipoVino = (
  emb: EmbotelladoRegistro,
  ctx: {
    entradasUva: EntradaUva[];
    elaboraciones: ElaboracionRegistro[];
    depositos: Deposito[];
  }
): TipoVino => {
  if (emb.tipoVino) return emb.tipoVino;

  // 1. Check previous elaboration records for the origin tank
  const matchingElab = ctx.elaboraciones.find(
    (el) =>
      (el.depositoDestinoId === emb.depositoProcedenciaId ||
        el.depositoOrigenId === emb.depositoProcedenciaId) &&
      el.tipoVino
  );
  if (matchingElab?.tipoVino) return matchingElab.tipoVino;

  // 2. Check previous grape intake records for the origin tank
  const matchingEntrada = ctx.entradasUva.find(
    (ent) => ent.depositoDestinoId === emb.depositoProcedenciaId
  );
  if (matchingEntrada?.tipoVino) return matchingEntrada.tipoVino;

  // 3. Check current tank composition / wine name
  const dep = ctx.depositos.find((d) => d.id === emb.depositoProcedenciaId);
  if (dep && (dep.variedades.length > 0 || dep.vinoNombre)) {
    return inferTipoVinoFromVarieties(dep.variedades, dep.vinoNombre);
  }

  // 4. Fallback to brand
  return inferTipoVinoFromMarca(emb.marca);
};

export const TIPO_VINO_THEME: Record<
  TipoVino,
  {
    card: string;
    inner: string;
    footer: string;
    badge: string;
    dot: string;
  }
> = {
  Blanco: {
    card: 'bg-emerald-50/85 border-emerald-200',
    inner: 'bg-white/85 border border-emerald-100',
    footer: 'bg-emerald-100/50 border-t border-emerald-200',
    badge: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    dot: 'bg-emerald-500',
  },
  Rosado: {
    card: 'bg-pink-50/85 border-pink-200',
    inner: 'bg-white/85 border border-pink-100',
    footer: 'bg-pink-100/50 border-t border-pink-200',
    badge: 'bg-pink-100 text-pink-900 border-pink-300',
    dot: 'bg-pink-500',
  },
  Tinto: {
    card: 'bg-red-50/85 border-red-200',
    inner: 'bg-white/85 border border-red-100',
    footer: 'bg-red-100/50 border-t border-red-200',
    badge: 'bg-red-100 text-red-900 border-red-300',
    dot: 'bg-red-500',
  },
};

const WINE_ID_TAG_REGEX = /\[ID:\s*([^\]]+)\]\s*/gi;

export const extractWineIdFromObs = (
  obs?: string
): { wineId?: string; cleanObs: string } => {
  if (!obs) return { wineId: undefined, cleanObs: '' };
  let extracted: string | undefined;
  const cleanObs = obs
    .replace(WINE_ID_TAG_REGEX, (_match, captured) => {
      if (!extracted && typeof captured === 'string') {
        const trimmed = captured.trim();
        if (trimmed) extracted = trimmed;
      }
      return '';
    })
    .trim();
  return { wineId: extracted, cleanObs };
};

export const embedWineIdInObs = (
  obs?: string,
  wineId?: string
): string | undefined => {
  const { cleanObs } = extractWineIdFromObs(obs);
  const cleanId = (wineId || '').replace(/[\[\]]/g, '').trim();
  if (!cleanId) return cleanObs || undefined;
  return cleanObs ? `[ID: ${cleanId}] ${cleanObs}` : `[ID: ${cleanId}]`;
};

const MERMA_TAG_REGEX = /\[MERMA:\s*([^\]]+)\]\s*/gi;
const CONC_TAG_REGEX = /\[CONC:\s*([^\]]+)\]\s*/gi;
const MEZCLA_TAG_REGEX = /\[MEZCLA:\s*([^\]]+)\]\s*/gi;

export const extractElaboracionMetaFromObs = (
  obs?: string
): {
  wineId?: string;
  mermaLitros?: number;
  sulfitadoConcentracion?: string;
  mezclaComponentes?: MezclaComponenteItem[];
  cleanObs: string;
} => {
  if (!obs) return { cleanObs: '' };
  const { wineId, cleanObs: afterWineId } = extractWineIdFromObs(obs);
  let mermaLitros: number | undefined;
  let sulfitadoConcentracion: string | undefined;
  let mezclaComponentes: MezclaComponenteItem[] | undefined;

  const cleanObs = afterWineId
    .replace(MERMA_TAG_REGEX, (_m, captured) => {
      if (mermaLitros === undefined && typeof captured === 'string') {
        const val = Number(captured.trim().replace(',', '.'));
        if (Number.isFinite(val) && val > 0) mermaLitros = val;
      }
      return '';
    })
    .replace(CONC_TAG_REGEX, (_m, captured) => {
      if (!sulfitadoConcentracion && typeof captured === 'string') {
        const trimmed = captured.trim();
        if (trimmed) sulfitadoConcentracion = trimmed;
      }
      return '';
    })
    .replace(MEZCLA_TAG_REGEX, (_m, captured) => {
      if (!mezclaComponentes && typeof captured === 'string') {
        const parsed = captured
          .split('|')
          .map((part) => {
            const sepIdx = part.lastIndexOf(':');
            if (sepIdx <= 0) return null;
            const rawId = part.slice(0, sepIdx).trim();
            const rawLitros = Number(part.slice(sepIdx + 1).trim().replace(',', '.'));
            if (!rawId || !Number.isFinite(rawLitros) || rawLitros <= 0) return null;
            let depositoId = rawId;
            try {
              depositoId = decodeURIComponent(rawId);
            } catch {
              depositoId = rawId;
            }
            return { depositoId, litros: rawLitros };
          })
          .filter((item): item is MezclaComponenteItem => item !== null);
        if (parsed.length > 0) mezclaComponentes = parsed;
      }
      return '';
    })
    .trim();

  return {
    wineId,
    mermaLitros,
    sulfitadoConcentracion,
    mezclaComponentes,
    cleanObs,
  };
};

export const embedElaboracionMetaInObs = (
  obs?: string,
  meta?: {
    wineId?: string;
    mermaLitros?: number;
    sulfitadoConcentracion?: string;
    mezclaComponentes?: MezclaComponenteItem[];
  }
): string | undefined => {
  const { cleanObs } = extractElaboracionMetaFromObs(obs);
  const tags: string[] = [];

  const cleanId = (meta?.wineId || '').replace(/[\[\]]/g, '').trim();
  if (cleanId) tags.push(`[ID: ${cleanId}]`);

  const merma = Number(meta?.mermaLitros);
  if (Number.isFinite(merma) && merma > 0) {
    tags.push(`[MERMA: ${merma}]`);
  }

  const conc = (meta?.sulfitadoConcentracion || '').replace(/[\[\]]/g, '').trim();
  if (conc) tags.push(`[CONC: ${conc}]`);

  const mezcla = (meta?.mezclaComponentes || []).filter(
    (c) => c.depositoId && Number(c.litros) > 0
  );
  if (mezcla.length > 0) {
    const encoded = mezcla
      .map((c) => `${encodeURIComponent(c.depositoId)}:${Number(c.litros)}`)
      .join('|');
    tags.push(`[MEZCLA: ${encoded}]`);
  }

  const combined = [...tags, cleanObs].filter(Boolean).join(' ').trim();
  return combined || undefined;
};

export const resolveElaboracionWineId = (
  el: ElaboracionRegistro,
  depositos: Deposito[]
): string => {
  if (el.identificacionVino?.trim()) return el.identificacionVino.trim();
  if (el.destinoTipo === 'deposito' && el.depositoDestinoId) {
    const destDep = depositos.find((d) => d.id === el.depositoDestinoId);
    if (destDep?.vinoNombre?.trim()) return destDep.vinoNombre.trim();
  }
  const origDep = depositos.find((d) => d.id === el.depositoOrigenId);
  return origDep?.vinoNombre?.trim() || '';
};

export const resolveEmbotelladoWineId = (
  emb: EmbotelladoRegistro,
  ctx: {
    elaboraciones: ElaboracionRegistro[];
    depositos: Deposito[];
  }
): string => {
  if (emb.identificacionVino?.trim()) return emb.identificacionVino.trim();

  const sortedElabs = [...ctx.elaboraciones]
    .filter(
      (el) =>
        (el.depositoDestinoId === emb.depositoProcedenciaId ||
          el.depositoOrigenId === emb.depositoProcedenciaId) &&
        Boolean(el.identificacionVino?.trim())
    )
    .sort(
      (a, b) =>
        (b.fecha || '').localeCompare(a.fecha || '') ||
        (b.fechaRegistro || '').localeCompare(a.fechaRegistro || '')
    );

  const beforeOrOnDate = sortedElabs.find((el) => (el.fecha || '') <= (emb.fecha || '9999-12-31'));
  if (beforeOrOnDate?.identificacionVino?.trim()) {
    return beforeOrOnDate.identificacionVino.trim();
  }
  if (sortedElabs[0]?.identificacionVino?.trim()) {
    return sortedElabs[0].identificacionVino.trim();
  }

  const dep = ctx.depositos.find((d) => d.id === emb.depositoProcedenciaId);
  return dep?.vinoNombre?.trim() || '';
};

