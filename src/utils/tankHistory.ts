import {
  Deposito,
  ElaboracionRegistro,
  EmbotelladoRegistro,
  EntradaUva,
  TipoVino,
} from '../types/winery';
import { inferTipoVinoFromVarieties } from './wineType';

export const cleanTankLiters = (value: number): number => {
  const num = Number(value) || 0;
  return !Number.isFinite(num) || num < 0.01 ? 0 : Math.round(num * 100) / 100;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

export const getEntradaMostoLiters = (
  ent: Pick<EntradaUva, 'litrosMosto' | 'litrosEstimadosMosto' | 'kgTotales'>
): number =>
  cleanTankLiters(
    Number(ent.litrosMosto) ||
      Number(ent.litrosEstimadosMosto) ||
      Math.round((Number(ent.kgTotales) || 0) * 0.68)
  );

export const normalizeVarietyPercentages = (
  varieties: Deposito['variedades']
): Deposito['variedades'] => {
  const cleaned = (varieties || [])
    .map((v) => ({
      variedad: v.variedad,
      litros: round2(Math.max(0, Number(v.litros) || 0)),
      porcentaje: Number(v.porcentaje) || 0,
    }))
    .filter((v) => v.litros > 0.01);

  if (cleaned.length === 0) return [];

  const totalL = cleaned.reduce((sum, v) => sum + v.litros, 0);
  if (totalL <= 0) return [];

  // Largest-remainder rounding so percentages cleanly sum to 100%
  const rawPcts = cleaned.map((v) => (v.litros / totalL) * 100);
  const floors = rawPcts.map((p) => Math.floor(p));
  let remainder = 100 - floors.reduce((sum, p) => sum + p, 0);
  const indicesByFrac = rawPcts
    .map((p, idx) => ({ idx, frac: p - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < indicesByFrac.length && remainder > 0; i++) {
    floors[indicesByFrac[i].idx] += 1;
    remainder -= 1;
  }

  return cleaned
    .map((v, idx) => ({
      variedad: v.variedad,
      litros: v.litros,
      porcentaje: floors[idx],
    }))
    .sort((a, b) => b.litros - a.litros);
};

export const scaleTankVarietiesForNewLiters = (
  varieties: Deposito['variedades'] | undefined,
  targetLiters: number
): Deposito['variedades'] => {
  const cleanTarget = cleanTankLiters(targetLiters);
  if (cleanTarget <= 0 || !varieties || varieties.length === 0) return [];

  const currentTotal = varieties.reduce((sum, v) => sum + (Number(v.litros) || 0), 0);
  if (currentTotal <= 0) {
    const pctTotal = varieties.reduce((sum, v) => sum + (Number(v.porcentaje) || 0), 0) || 100;
    return normalizeVarietyPercentages(
      varieties.map((v) => ({
        variedad: v.variedad,
        litros: round2((cleanTarget * (Number(v.porcentaje) || 0)) / pctTotal),
        porcentaje: 0,
      }))
    );
  }

  const factor = cleanTarget / currentTotal;
  return normalizeVarietyPercentages(
    varieties.map((v) => ({
      variedad: v.variedad,
      litros: round2(Math.max(0, (Number(v.litros) || 0) * factor)),
      porcentaje: 0,
    }))
  );
};

export const adjustTankVarieties = (
  varieties: Deposito['variedades'] | undefined,
  desglose: EntradaUva['desgloseVariedades'],
  kgTotales: number,
  totalLiters: number,
  sign: 1 | -1
): Deposito['variedades'] => {
  const currentVarieties = (varieties || []).map((cv) => ({
    variedad: cv.variedad,
    litros: round2(Number(cv.litros) || 0),
    porcentaje: Number(cv.porcentaje) || 0,
  }));
  const denom = kgTotales || desglose.reduce((sum, v) => sum + (Number(v.kg) || 0), 0) || 1;

  desglose.forEach((v) => {
    const vLiters = round2(((Number(v.kg) || 0) / denom) * totalLiters);
    if (vLiters <= 0) return;
    const idx = currentVarieties.findIndex(
      (cv) => cv.variedad.trim().toLowerCase() === v.variedad.trim().toLowerCase()
    );
    if (idx >= 0) {
      currentVarieties[idx] = {
        ...currentVarieties[idx],
        litros: round2(Math.max(0, currentVarieties[idx].litros + sign * vLiters)),
      };
    } else if (sign > 0) {
      currentVarieties.push({
        variedad: v.variedad,
        litros: vLiters,
        porcentaje: 0,
      });
    }
  });

  return normalizeVarietyPercentages(currentVarieties);
};

export const mergeTransferredVarieties = (
  destVarieties: Deposito['variedades'] | undefined,
  sourceVarieties: Deposito['variedades'] | undefined,
  fallbackPcts: Array<{ variedad: string; porcentaje: number }>,
  movedLiters: number
): Deposito['variedades'] => {
  const merged = (destVarieties || []).map((v) => ({
    variedad: v.variedad,
    litros: round2(Number(v.litros) || 0),
    porcentaje: Number(v.porcentaje) || 0,
  }));
  const cleanMoved = cleanTankLiters(movedLiters);
  if (cleanMoved <= 0) return normalizeVarietyPercentages(merged);

  const srcPool =
    sourceVarieties && sourceVarieties.length > 0
      ? sourceVarieties.map((v) => ({
          variedad: v.variedad,
          weight: Number(v.litros) || Number(v.porcentaje) || 0,
        }))
      : (fallbackPcts || []).map((v) => ({
          variedad: v.variedad,
          weight: Number(v.porcentaje) || 0,
        }));

  const totalWeight = srcPool.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) return normalizeVarietyPercentages(merged);

  srcPool.forEach((item) => {
    const addLiters = round2((item.weight / totalWeight) * cleanMoved);
    if (addLiters <= 0) return;
    const idx = merged.findIndex(
      (m) => m.variedad.trim().toLowerCase() === item.variedad.trim().toLowerCase()
    );
    if (idx >= 0) {
      merged[idx] = {
        ...merged[idx],
        litros: round2((Number(merged[idx].litros) || 0) + addLiters),
      };
    } else {
      merged.push({
        variedad: item.variedad,
        litros: addLiters,
        porcentaje: 0,
      });
    }
  });

  return normalizeVarietyPercentages(merged);
};

export const sanitizeDepositoEmptyState = (dep: Deposito): Deposito => {
  const litros = cleanTankLiters(dep.litrosActuales);
  if (litros <= 0) {
    return {
      ...dep,
      litrosActuales: 0,
      estado: 'Vacío',
      vinoNombre: '',
      variedades: [],
    };
  }
  return {
    ...dep,
    litrosActuales: litros,
    variedades: normalizeVarietyPercentages(dep.variedades),
  };
};

type TimelineEvent =
  | { kind: 'entrada'; fecha: string; phase: 0; ts: string; id: string; ent: EntradaUva }
  | { kind: 'elab'; fecha: string; phase: 1 | 2; ts: string; id: string; el: ElaboracionRegistro }
  | { kind: 'emb'; fecha: string; phase: 3; ts: string; id: string; emb: EmbotelladoRegistro };

const isVendimiaLinkedOp = (op: ElaboracionRegistro['operacionRealizada']): boolean =>
  op === 'Entrada mosto (Prensa)' || op === 'Encubado pasta (Despalillado)';

export interface TankReplaySnapshot {
  litros: number;
  variedades: Deposito['variedades'];
  tipoVino?: TipoVino;
  anada?: number;
  gradoAlcoholico?: number;
  identificacionVino: string;
  estado: Deposito['estado'];
  ultimaOperacion?: string;
  fechaUltimaOperacion?: string;
}

const getEventTankIds = (ev: TimelineEvent): string[] => {
  if (ev.kind === 'entrada') {
    return ev.ent.depositoDestinoId ? [ev.ent.depositoDestinoId] : [];
  }
  if (ev.kind === 'emb') {
    return ev.emb.depositoProcedenciaId ? [ev.emb.depositoProcedenciaId] : [];
  }
  const ids = new Set<string>();
  if (ev.el.depositoOrigenId) ids.add(ev.el.depositoOrigenId);
  if (ev.el.destinoTipo === 'deposito' && ev.el.depositoDestinoId) {
    ids.add(ev.el.depositoDestinoId);
  }
  (ev.el.mezclaComponentes || []).forEach((c) => {
    if (c.depositoId && Number(c.litros) > 0) ids.add(c.depositoId);
  });
  return Array.from(ids);
};

/**
 * Replays chronological tank states from vendimia -> elaboración -> embotellado.
 * Only connected components rooted in at least one `EntradaUva` are reset to 0L before replay,
 * so tanks seeded purely by manual edits (without vendimia history) are never wiped.
 */
export const replayWineryHistory = (
  baseDepositos: Deposito[],
  entradasUva: EntradaUva[],
  elaboraciones: ElaboracionRegistro[],
  embotellados: EmbotelladoRegistro[],
  options?: {
    upToDate?: string;
    excludeElaboracionId?: string;
  }
): {
  depositos: Deposito[];
  snapshots: Map<string, TankReplaySnapshot>;
  replayedTankIds: Set<string>;
} => {
  const upToDate = options?.upToDate;
  const excludeElabId = options?.excludeElaboracionId;

  const filteredEntradas = entradasUva.filter(
    (e) => !upToDate || (e.fecha || '') <= upToDate
  );
  const filteredElabs = elaboraciones.filter(
    (el) => el.id !== excludeElabId && (!upToDate || (el.fecha || '') <= upToDate)
  );
  const filteredEmbs = embotellados.filter(
    (emb) => !upToDate || (emb.fecha || '') <= upToDate
  );

  // Build connected components of tanks across ALL events (unfiltered) to know which
  // components are anchored in real vendimia entries vs pure manual tank stocks.
  const allEventsForComponents: TimelineEvent[] = [
    ...entradasUva.map((ent) => ({
      kind: 'entrada' as const,
      fecha: ent.fecha || '',
      phase: 0 as const,
      ts: ent.fechaRegistro || '',
      id: ent.id,
      ent,
    })),
    ...elaboraciones
      .filter((el) => el.id !== excludeElabId)
      .map((el) => ({
        kind: 'elab' as const,
        fecha: el.fecha || '',
        phase: (isVendimiaLinkedOp(el.operacionRealizada) ? 1 : 2) as 1 | 2,
        ts: el.fechaRegistro || '',
        id: el.id,
        el,
      })),
    ...embotellados.map((emb) => ({
      kind: 'emb' as const,
      fecha: emb.fecha || '',
      phase: 3 as const,
      ts: emb.fechaRegistro || '',
      id: emb.id,
      emb,
    })),
  ];

  const adjacency = new Map<string, Set<string>>();
  const ensureNode = (id: string) => {
    if (!adjacency.has(id)) adjacency.set(id, new Set());
  };
  allEventsForComponents.forEach((ev) => {
    const ids = getEventTankIds(ev);
    ids.forEach((id) => ensureNode(id));
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        adjacency.get(ids[i])!.add(ids[j]);
        adjacency.get(ids[j])!.add(ids[i]);
      }
    }
  });

  const vendimiaRoots = new Set(
    entradasUva.map((e) => e.depositoDestinoId).filter((id): id is string => Boolean(id))
  );

  const replayedTankIds = new Set<string>();
  const visited = new Set<string>();
  for (const nodeId of adjacency.keys()) {
    if (visited.has(nodeId)) continue;
    const comp: string[] = [];
    let hasVendimiaRoot = false;
    const queue = [nodeId];
    visited.add(nodeId);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(curr);
      if (vendimiaRoots.has(curr)) hasVendimiaRoot = true;
      for (const nxt of adjacency.get(curr) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    if (hasVendimiaRoot) {
      comp.forEach((id) => replayedTankIds.add(id));
    }
  }

  // Initialize state map
  const depMap = new Map<string, Deposito>();
  const metaMap = new Map<
    string,
    { tipoVino?: TipoVino; anada?: number; gradoAlcoholico?: number }
  >();

  baseDepositos.forEach((d) => {
    if (replayedTankIds.has(d.id)) {
      depMap.set(d.id, {
        ...d,
        litrosActuales: 0,
        variedades: [],
        vinoNombre: '',
        estado: 'Vacío',
        ultimaOperacion: undefined,
        fechaUltimaOperacion: undefined,
      });
      metaMap.set(d.id, {});
    } else {
      const sanitized = sanitizeDepositoEmptyState(d);
      depMap.set(d.id, sanitized);
      metaMap.set(d.id, {
        tipoVino:
          sanitized.variedades.length > 0
            ? inferTipoVinoFromVarieties(sanitized.variedades, sanitized.vinoNombre)
            : undefined,
        anada: sanitized.anoCosecha,
      });
    }
  });

  // Sort active events chronologically
  const events: TimelineEvent[] = [
    ...filteredEntradas.map((ent) => ({
      kind: 'entrada' as const,
      fecha: ent.fecha || '',
      phase: 0 as const,
      ts: ent.fechaRegistro || '',
      id: ent.id,
      ent,
    })),
    ...filteredElabs.map((el) => ({
      kind: 'elab' as const,
      fecha: el.fecha || '',
      phase: (isVendimiaLinkedOp(el.operacionRealizada) ? 1 : 2) as 1 | 2,
      ts: el.fechaRegistro || '',
      id: el.id,
      el,
    })),
    ...filteredEmbs.map((emb) => ({
      kind: 'emb' as const,
      fecha: emb.fecha || '',
      phase: 3 as const,
      ts: emb.fechaRegistro || '',
      id: emb.id,
      emb,
    })),
  ].sort((a, b) => {
    const fCmp = a.fecha.localeCompare(b.fecha);
    if (fCmp !== 0) return fCmp;
    if (a.phase !== b.phase) return a.phase - b.phase;
    const tCmp = a.ts.localeCompare(b.ts);
    if (tCmp !== 0) return tCmp;
    return a.id.localeCompare(b.id);
  });

  const applyEvent = (ev: TimelineEvent) => {
    if (ev.kind === 'entrada') {
      const ent = ev.ent;
      const depId = ent.depositoDestinoId;
      if (!depId || !replayedTankIds.has(depId)) return;
      const d = depMap.get(depId);
      if (!d) return;

      const addedLiters = getEntradaMostoLiters(ent);
      const curr = cleanTankLiters(d.litrosActuales);
      const cap = Number(d.capacidadLitros) || 0;
      const newLitros =
        cap > 0 ? Math.min(cap, cleanTankLiters(curr + addedLiters)) : cleanTankLiters(curr + addedLiters);
      const cleanBaseVars = curr > 0 ? scaleTankVarietiesForNewLiters(d.variedades, curr) : [];
      const updatedVars = adjustTankVarieties(
        cleanBaseVars,
        ent.desgloseVariedades || [],
        ent.kgTotales,
        addedLiters,
        1
      );
      const tipoVinoEnt =
        ent.tipoVino || inferTipoVinoFromVarieties(ent.desgloseVariedades || [], ent.parcelaNombre);
      const nextEstado: Deposito['estado'] =
        curr <= 0 || d.estado === 'Vacío'
          ? tipoVinoEnt === 'Tinto'
            ? 'Maceración / Vendimia'
            : 'Fermentación Alcohólica'
          : d.estado;

      depMap.set(depId, {
        ...d,
        litrosActuales: newLitros,
        anoCosecha: ent.anada || d.anoCosecha,
        vinoNombre: ent.identificacionVino?.trim() || (curr > 0 ? d.vinoNombre : '') || '',
        estado: nextEstado,
        variedades: updatedVars,
        ultimaOperacion: `Entrada uva vendimia (${ent.kgTotales} kg)`,
        fechaUltimaOperacion: ent.fecha,
      });

      const prevMeta = metaMap.get(depId) || {};
      metaMap.set(depId, {
        tipoVino:
          updatedVars.length > 0
            ? curr > 0 && prevMeta.tipoVino && prevMeta.tipoVino !== tipoVinoEnt
              ? inferTipoVinoFromVarieties(updatedVars, ent.identificacionVino || d.vinoNombre)
              : tipoVinoEnt
            : tipoVinoEnt,
        anada: ent.anada || prevMeta.anada || d.anoCosecha,
        gradoAlcoholico: ent.gradoBaboBaume ?? prevMeta.gradoAlcoholico,
      });
      return;
    }

    if (ev.kind === 'emb') {
      const emb = ev.emb;
      const depId = emb.depositoProcedenciaId;
      if (!depId || !replayedTankIds.has(depId)) return;
      const d = depMap.get(depId);
      if (!d) return;

      const curr = cleanTankLiters(d.litrosActuales);
      const rest = cleanTankLiters(Math.max(0, curr - (Number(emb.cantidadLitros) || 0)));
      depMap.set(depId, {
        ...d,
        litrosActuales: rest,
        variedades: rest <= 0 ? [] : scaleTankVarietiesForNewLiters(d.variedades, rest),
        vinoNombre: rest <= 0 ? '' : emb.identificacionVino?.trim() || d.vinoNombre || '',
        estado: rest <= 0 ? 'Vacío' : d.estado,
        ultimaOperacion:
          rest <= 0
            ? undefined
            : `Embotellado Lote ${emb.lote} (${emb.cantidadBotellas075} bot)`,
        fechaUltimaOperacion: rest <= 0 ? undefined : emb.fecha,
      });
      if (rest <= 0) {
        metaMap.set(depId, {});
      }
      return;
    }

    // Elaboración event
    const elab = ev.el;
    const involvedIds = getEventTankIds(ev);
    if (!involvedIds.some((id) => replayedTankIds.has(id))) return;

    const isVendLinked = isVendimiaLinkedOp(elab.operacionRealizada);
    const isLegacyLossOut = elab.destinoTipo === 'merma_limpieza';
    const mermaOut = isLegacyLossOut ? 0 : Math.max(0, Number(elab.mermaLitros) || 0);
    const validMix = (elab.mezclaComponentes || []).filter(
      (c) => Boolean(c.depositoId) && Number(c.litros) > 0
    );

    if (validMix.length > 0) {
      const targetTankId =
        elab.destinoTipo === 'deposito' && elab.depositoDestinoId
          ? elab.depositoDestinoId
          : elab.depositoOrigenId;
      const totalMixedLiters = cleanTankLiters(
        validMix.reduce((sum, c) => sum + Number(c.litros), 0)
      );
      const outByTank = new Map<string, number>();
      validMix.forEach((c) => {
        outByTank.set(c.depositoId, cleanTankLiters((outByTank.get(c.depositoId) || 0) + Number(c.litros)));
      });

      // Snapshot blend sources BEFORE mutating any tank
      let incomingBlendVarieties: Deposito['variedades'] = [];
      let primaryCompId = validMix[0].depositoId;
      let primaryCompMax = -1;
      validMix.forEach((c) => {
        const compLit = Number(c.litros) || 0;
        if (compLit > primaryCompMax) {
          primaryCompMax = compLit;
          primaryCompId = c.depositoId;
        }
        const compDep = depMap.get(c.depositoId);
        const compCurr = cleanTankLiters(compDep?.litrosActuales || 0);
        const compVars =
          compDep && compCurr > 0
            ? scaleTankVarietiesForNewLiters(compDep.variedades, compCurr)
            : undefined;
        incomingBlendVarieties = mergeTransferredVarieties(
          incomingBlendVarieties,
          compVars,
          elab.porcentajesVariedades,
          compLit
        );
      });

      const primaryDepBefore = depMap.get(primaryCompId);
      const primaryMetaBefore = metaMap.get(primaryCompId) || {};

      involvedIds.forEach((tankId) => {
        if (!replayedTankIds.has(tankId)) return;
        const d = depMap.get(tankId);
        if (!d) return;

        const currLitros = cleanTankLiters(d.litrosActuales);
        const capLitros = Number(d.capacidadLitros) || 0;
        const outFromMix = outByTank.get(tankId) || 0;
        const inFromMix = tankId === targetTankId ? totalMixedLiters : 0;
        const mermaHere = tankId === elab.depositoOrigenId ? mermaOut : 0;
        const remainingOwnLiters = cleanTankLiters(Math.max(0, currLitros - outFromMix - mermaHere));
        const rawNewLitros = cleanTankLiters(Math.max(0, currLitros + inFromMix - outFromMix - mermaHere));
        const newLitros = capLitros > 0 ? Math.min(capLitros, rawNewLitros) : rawNewLitros;

        let newVarieties: Deposito['variedades'] = [];
        if (newLitros > 0) {
          if (tankId === targetTankId && inFromMix > 0) {
            const ownScaled =
              remainingOwnLiters > 0
                ? scaleTankVarietiesForNewLiters(d.variedades, remainingOwnLiters)
                : [];
            const combined = mergeTransferredVarieties(
              ownScaled,
              incomingBlendVarieties,
              elab.porcentajesVariedades,
              inFromMix
            );
            newVarieties = scaleTankVarietiesForNewLiters(combined, newLitros);
          } else {
            newVarieties = scaleTankVarietiesForNewLiters(d.variedades, newLitros);
          }
        }

        const newEstado: Deposito['estado'] =
          newLitros <= 0
            ? 'Vacío'
            : tankId === targetTankId
            ? d.tipoRecipiente.includes('Barrica')
              ? 'Crianza en madera'
              : 'Estabilización / Reposo'
            : d.estado;

        const newVinoNombre =
          newLitros <= 0
            ? ''
            : tankId === targetTankId
            ? elab.identificacionVino?.trim() ||
              (remainingOwnLiters > 0 ? d.vinoNombre : '') ||
              primaryDepBefore?.vinoNombre ||
              ''
            : d.vinoNombre || '';

        depMap.set(tankId, {
          ...d,
          litrosActuales: newLitros,
          anoCosecha: tankId === targetTankId ? elab.anada || primaryMetaBefore.anada || d.anoCosecha : d.anoCosecha,
          vinoNombre: newVinoNombre,
          variedades: newVarieties,
          estado: newEstado,
          ultimaOperacion:
            newLitros <= 0
              ? undefined
              : tankId === targetTankId
              ? `${elab.operacionRealizada} (${validMix.map((c) => c.depositoId).join('+')})`
              : `Aporte a ${elab.operacionRealizada} -> Dep. ${targetTankId}`,
          fechaUltimaOperacion: newLitros <= 0 ? undefined : elab.fecha,
        });

        if (newLitros <= 0) {
          metaMap.set(tankId, {});
        } else if (tankId === targetTankId) {
          metaMap.set(tankId, {
            tipoVino:
              newVarieties.length > 0
                ? inferTipoVinoFromVarieties(newVarieties, newVinoNombre)
                : elab.tipoVino || primaryMetaBefore.tipoVino,
            anada: elab.anada || primaryMetaBefore.anada || d.anoCosecha,
            gradoAlcoholico: elab.gradoAlcoholico ?? primaryMetaBefore.gradoAlcoholico,
          });
        }
      });
      return;
    }

    // Standard single-origin operation or transfer
    const isTransferOut =
      elab.destinoTipo === 'deposito' &&
      Boolean(elab.depositoDestinoId) &&
      elab.depositoDestinoId !== elab.depositoOrigenId;

    const origBefore = depMap.get(elab.depositoOrigenId);
    const origMetaBefore = metaMap.get(elab.depositoOrigenId) || {};
    const origCurrBefore = cleanTankLiters(origBefore?.litrosActuales || 0);
    const origVarsBefore =
      origBefore && origCurrBefore > 0
        ? scaleTankVarietiesForNewLiters(origBefore.variedades, origCurrBefore)
        : undefined;

    const deductedFromOrigin =
      isVendLinked ? 0 : (isTransferOut || isLegacyLossOut ? Number(elab.cantidadLitros) || 0 : 0) + mermaOut;

    if (origBefore && replayedTankIds.has(origBefore.id)) {
      const newLitros =
        deductedFromOrigin > 0
          ? cleanTankLiters(Math.max(0, origCurrBefore - deductedFromOrigin))
          : origCurrBefore;

      const newVarieties =
        newLitros <= 0
          ? []
          : isVendLinked
          ? origVarsBefore || []
          : deductedFromOrigin > 0
          ? scaleTankVarietiesForNewLiters(origBefore.variedades, newLitros)
          : origVarsBefore && origVarsBefore.length > 0
          ? origVarsBefore
          : normalizeVarietyPercentages(
              (elab.porcentajesVariedades || []).map((v) => ({
                variedad: v.variedad,
                litros: round2((newLitros * (Number(v.porcentaje) || 0)) / 100),
                porcentaje: v.porcentaje,
              }))
            );

      let newEstado: Deposito['estado'] = origBefore.estado;
      if (newLitros <= 0) {
        newEstado = 'Vacío';
      } else if (!isVendLinked) {
        if (elab.operacionRealizada.includes('Crianza')) {
          newEstado = 'Crianza sobre lías';
        } else if (
          elab.operacionRealizada === 'Fin FA' ||
          elab.operacionRealizada === 'Descube/Prensado' ||
          elab.operacionRealizada.toLowerCase().includes('trasiego')
        ) {
          newEstado = 'Estabilización / Reposo';
        } else if (
          elab.operacionRealizada.includes('embotellar') ||
          elab.operacionRealizada.includes('abrillantado')
        ) {
          newEstado = 'Listo para embotellar';
        } else if (origBefore.estado === 'Vacío') {
          newEstado = 'Estabilización / Reposo';
        }
      }

      const newVinoNombre =
        newLitros <= 0
          ? ''
          : elab.destinoTipo === 'mismo_deposito' && elab.identificacionVino?.trim()
          ? elab.identificacionVino.trim()
          : origBefore.vinoNombre || '';

      depMap.set(origBefore.id, {
        ...origBefore,
        litrosActuales: newLitros,
        variedades: newVarieties,
        estado: newEstado,
        vinoNombre: newVinoNombre,
        ultimaOperacion:
          newLitros <= 0
            ? undefined
            : isVendLinked
            ? origBefore.ultimaOperacion
            : mermaOut > 0
            ? `${elab.operacionRealizada} (Merma ${mermaOut} L)`
            : elab.operacionRealizada,
        fechaUltimaOperacion: newLitros <= 0 ? undefined : elab.fecha,
      });

      if (newLitros <= 0) {
        metaMap.set(origBefore.id, {});
      } else if (!isVendLinked) {
        metaMap.set(origBefore.id, {
          tipoVino:
            newVarieties.length > 0
              ? inferTipoVinoFromVarieties(newVarieties, newVinoNombre)
              : elab.tipoVino || origMetaBefore.tipoVino,
          anada: elab.anada || origMetaBefore.anada || origBefore.anoCosecha,
          gradoAlcoholico: elab.gradoAlcoholico ?? origMetaBefore.gradoAlcoholico,
        });
      }
    }

    if (isTransferOut && elab.depositoDestinoId) {
      const destBefore = depMap.get(elab.depositoDestinoId);
      if (destBefore && replayedTankIds.has(destBefore.id)) {
        const destCurr = cleanTankLiters(destBefore.litrosActuales);
        const capLitros = Number(destBefore.capacidadLitros) || 0;
        const movedLitros = cleanTankLiters(Number(elab.cantidadLitros) || 0);
        const addedTotal = cleanTankLiters(destCurr + movedLitros);
        const newLitros = capLitros > 0 ? Math.min(capLitros, addedTotal) : addedTotal;

        // If destination was empty, ALWAYS start fresh (zero stale varieties!)
        const cleanDestBase =
          destCurr > 0 ? scaleTankVarietiesForNewLiters(destBefore.variedades, destCurr) : [];

        // Always take the real varieties sitting in the origin tank at THIS exact date
        const mergedVars = mergeTransferredVarieties(
          cleanDestBase,
          origVarsBefore,
          elab.porcentajesVariedades,
          movedLitros
        );
        const finalVars = scaleTankVarietiesForNewLiters(mergedVars, newLitros);

        const destEstado: Deposito['estado'] =
          newLitros <= 0
            ? 'Vacío'
            : destBefore.tipoRecipiente.includes('Barrica')
            ? 'Crianza en madera'
            : 'Estabilización / Reposo';

        const destVinoNombre =
          newLitros <= 0
            ? ''
            : elab.identificacionVino?.trim() ||
              origBefore?.vinoNombre?.trim() ||
              (destCurr > 0 ? destBefore.vinoNombre : '') ||
              '';

        depMap.set(destBefore.id, {
          ...destBefore,
          litrosActuales: newLitros,
          anoCosecha: elab.anada || origMetaBefore.anada || destBefore.anoCosecha,
          vinoNombre: destVinoNombre,
          variedades: finalVars,
          estado: destEstado,
          ultimaOperacion: `Recepción ${elab.operacionRealizada} desde ${elab.depositoOrigenId}`,
          fechaUltimaOperacion: elab.fecha,
        });

        metaMap.set(destBefore.id, {
          tipoVino:
            finalVars.length > 0
              ? inferTipoVinoFromVarieties(finalVars, destVinoNombre)
              : elab.tipoVino || origMetaBefore.tipoVino,
          anada: elab.anada || origMetaBefore.anada || destBefore.anoCosecha,
          gradoAlcoholico: elab.gradoAlcoholico ?? origMetaBefore.gradoAlcoholico,
        });
      }
    }
  };

  events.forEach(applyEvent);

  const depositosOut = baseDepositos.map((d) => sanitizeDepositoEmptyState(depMap.get(d.id) || d));
  const snapshots = new Map<string, TankReplaySnapshot>();

  depositosOut.forEach((d) => {
    const meta = metaMap.get(d.id) || {};
    const inferredTipo =
      d.litrosActuales > 0 && d.variedades.length > 0
        ? inferTipoVinoFromVarieties(d.variedades, d.vinoNombre)
        : meta.tipoVino;
    snapshots.set(d.id, {
      litros: d.litrosActuales,
      variedades: d.variedades,
      tipoVino: inferredTipo,
      anada: meta.anada || d.anoCosecha,
      gradoAlcoholico: meta.gradoAlcoholico,
      identificacionVino: d.vinoNombre || '',
      estado: d.estado,
      ultimaOperacion: d.ultimaOperacion,
      fechaUltimaOperacion: d.fechaUltimaOperacion,
    });
  });

  return { depositos: depositosOut, snapshots, replayedTankIds };
};
