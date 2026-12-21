import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Droplet,
  Edit2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useWinery } from '../context/WineryContext';
import {
  Deposito,
  ElaboracionDestinoItem,
  ElaboracionRegistro,
  MezclaComponenteItem,
  OperacionElaboracion,
  TIPOS_VINO,
  TipoVino,
  VARIEDADES_PREDEFINIDAS,
} from '../types/winery';
import {
  TIPO_VINO_THEME,
  inferTipoVinoFromVarieties,
  resolveElaboracionWineId,
} from '../utils/wineType';
import { getLocalIsoDate } from '../utils/dateUtils';
import {
  estimateBagazoDescubeKg,
  parseBagazoKgFromObservaciones,
} from '../utils/appccAutomation';
import {
  TankReplaySnapshot,
  cleanTankLiters,
  normalizeVarietyPercentages,
  replayWineryHistory,
} from '../utils/tankHistory';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

const OPERACIONES_ENOLOGICAS: OperacionElaboracion[] = [
  'Battonage sobre lías finas',
  'Clarificación',
  'Descube/Prensado',
  'Desfangado estático en frío',
  'Ensamblaje / Coupage',
  'Filtración',
  'Fin FA',
  'Sulfitado',
  'Trasiego y desborre',
];

const OPERACIONES_FILTRO: OperacionElaboracion[] = [
  'Entrada mosto (Prensa)',
  'Encubado pasta (Despalillado)',
  ...OPERACIONES_ENOLOGICAS,
  'Correcciones',
  'Estabilización por frío',
  'Fermentación maloláctica',
];

const parseSulfitadoMlL = (raw?: string): string => {
  const txt = (raw || '').trim();
  if (!txt) return '';
  const mlMatch = txt.match(/^(\d+(?:[.,]\d+)?)\s*(?:ml\/l)?$/i);
  if (mlMatch) return mlMatch[1].replace(',', '.');
  return '';
};

const isPastaKgElab = (el: ElaboracionRegistro): boolean =>
  el.operacionRealizada === 'Encubado pasta (Despalillado)';

const stripBagazoTag = (obs?: string): string =>
  (obs || '')
    .replace(/(?:^|\s*·\s*)Bagazo(?:\s+de\s+prensado)?\s*:\s*\d+(?:[.,]\d+)?\s*kg/gi, '')
    .replace(/^\s*·\s*/, '')
    .trim();

interface ElaboracionViewProps {
  initialOpenModal?: boolean;
  preselectedDepositoId?: string;
}

export const ElaboracionView: React.FC<ElaboracionViewProps> = ({
  initialOpenModal = false,
  preselectedDepositoId,
}) => {
  const {
    depositos,
    entradasUva,
    elaboraciones,
    embotellados,
    addElaboracion,
    addElaboracionMulti,
    updateElaboracion,
    deleteElaboracion,
  } = useWinery();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDepositoFilter, setSelectedDepositoFilter] = useState(preselectedDepositoId || '');
  const [selectedOperacionFilter, setSelectedOperacionFilter] = useState('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(initialOpenModal);
  const [editingElaboracion, setEditingElaboracion] = useState<ElaboracionRegistro | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete modal state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    elabId: string;
    details: string;
  }>({
    isOpen: false,
    elabId: '',
    details: '',
  });

  // Form State
  const [formData, setFormData] = useState<{
    fecha: string;
    depositoOrigenId: string;
    depositoDestinoId?: string;
    destinoTipo: 'mismo_deposito' | 'deposito' | 'embotellado' | 'merma_limpieza';
    cantidadLitros: number;
    operacionRealizada: OperacionElaboracion;
    tipoVino: TipoVino;
    anada: number;
    gradoAlcoholico: number;
    tieneMerma: boolean;
    mermaLitros: number;
    sulfitadoMlL: string;
    sulfitadoConcentracion: string;
    cantidadSulfitado: string;
    detalleCorreccion: string;
    identificacionVino: string;
    observaciones: string;
    bagazoKg: number;
    porcentajesVariedades: Array<{ variedad: string; porcentaje: number }>;
  }>({
    fecha: getLocalIsoDate(),
    depositoOrigenId: preselectedDepositoId || depositos[0]?.id || '1',
    depositoDestinoId:
      depositos.find((d) => d.id !== (preselectedDepositoId || depositos[0]?.id || '1'))?.id || '',
    destinoTipo: 'mismo_deposito',
    cantidadLitros: 1000,
    operacionRealizada: 'Battonage sobre lías finas',
    tipoVino: 'Blanco',
    anada: new Date().getFullYear(),
    gradoAlcoholico: 12.5,
    tieneMerma: false,
    mermaLitros: 0,
    sulfitadoMlL: '',
    sulfitadoConcentracion: '',
    cantidadSulfitado: '',
    detalleCorreccion: '',
    identificacionVino: '',
    observaciones: '',
    bagazoKg: 300,
    porcentajesVariedades: [{ variedad: VARIEDADES_PREDEFINIDAS[0], porcentaje: 100 }],
  });

  const [multiDestinos, setMultiDestinos] = useState<
    Array<{ depositoDestinoId: string; cantidadLitros: number; identificacionVino: string }>
  >([]);
  const [mezclaComponentes, setMezclaComponentes] = useState<MezclaComponenteItem[]>([]);

  const formatLitersEs = (value: number): string =>
    (Math.round(value * 100) / 100).toLocaleString('es-ES', {
      maximumFractionDigits: 2,
    });

  const getReplayAtDate = (
    targetDate: string,
    excludeElabId?: string
  ): Map<string, TankReplaySnapshot> => {
    const refDate = targetDate || getLocalIsoDate();
    return replayWineryHistory(depositos, entradasUva, elaboraciones, embotellados, {
      upToDate: refDate,
      excludeElaboracionId: excludeElabId,
    }).snapshots;
  };

  const formSnapshotsAtDate = useMemo(
    () =>
      replayWineryHistory(depositos, entradasUva, elaboraciones, embotellados, {
        upToDate: formData.fecha || getLocalIsoDate(),
        excludeElaboracionId: editingElaboracion?.id,
      }).snapshots,
    [depositos, entradasUva, elaboraciones, embotellados, formData.fecha, editingElaboracion?.id]
  );

  const getTankCurrentMetadata = (
    depId: string,
    targetDate?: string,
    excludeElabId?: string,
    precomputedSnapshots?: Map<string, TankReplaySnapshot>
  ): {
    litros: number;
    tipoVino: TipoVino;
    anada: number;
    gradoAlcoholico: number;
    identificacionVino: string;
    porcentajesVariedades: Array<{ variedad: string; porcentaje: number }>;
    hasRealVarieties: boolean;
  } => {
    const refDate = targetDate || getLocalIsoDate();
    const fallbackYear = Number(refDate.slice(0, 4)) || new Date().getFullYear();
    const snapshots =
      precomputedSnapshots || getReplayAtDate(refDate, excludeElabId);
    const snap = snapshots.get(depId);
    const depObj = depositos.find((d) => d.id === depId);

    const hasRealVars = Boolean(snap && snap.litros > 0 && snap.variedades.length > 0);
    const pctVars = hasRealVars
      ? snap!.variedades.map((v) => ({ variedad: v.variedad, porcentaje: v.porcentaje }))
      : [{ variedad: VARIEDADES_PREDEFINIDAS[0], porcentaje: 100 }];
    const wineId = snap && snap.litros > 0 ? snap.identificacionVino || '' : '';
    const tipoVino: TipoVino =
      snap && snap.litros > 0 && snap.tipoVino
        ? snap.tipoVino
        : hasRealVars
        ? inferTipoVinoFromVarieties(pctVars, wineId)
        : 'Blanco';

    return {
      litros: cleanTankLiters(snap?.litros || 0),
      tipoVino,
      anada: snap?.anada || depObj?.anoCosecha || fallbackYear,
      gradoAlcoholico: snap?.gradoAlcoholico ?? 12.5,
      identificacionVino: wineId,
      porcentajesVariedades: pctVars,
      hasRealVarieties: hasRealVars,
    };
  };

  const sortedDepositos = useMemo(
    () =>
      [...depositos].sort((a, b) =>
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
      ),
    [depositos]
  );

  const getTankLitersAtDate = (
    dep: Deposito,
    targetDate: string,
    precomputedSnapshots?: Map<string, TankReplaySnapshot>
  ): number => {
    const snapshots =
      precomputedSnapshots ||
      (targetDate === formData.fecha ? formSnapshotsAtDate : getReplayAtDate(targetDate, editingElaboracion?.id));
    return cleanTankLiters(snapshots.get(dep.id)?.litros || 0);
  };

  const computeBlendVarietiesAndTipo = (
    components: MezclaComponenteItem[],
    fallbackVars: Array<{ variedad: string; porcentaje: number }>,
    fallbackTipo: TipoVino,
    snapshots: Map<string, TankReplaySnapshot> = formSnapshotsAtDate
  ): {
    porcentajesVariedades: Array<{ variedad: string; porcentaje: number }>;
    tipoVino: TipoVino;
  } => {
    const valid = components.filter((c) => c.depositoId && Number(c.litros) > 0);
    if (valid.length === 0) {
      return { porcentajesVariedades: fallbackVars, tipoVino: fallbackTipo };
    }
    const varLitersMap = new Map<string, number>();
    valid.forEach((comp) => {
      const snap = snapshots.get(comp.depositoId);
      const compVars =
        snap && snap.litros > 0 && snap.variedades.length > 0
          ? snap.variedades.map((v) => ({
              variedad: v.variedad,
              weight: Number(v.litros) || Number(v.porcentaje) || 0,
            }))
          : [];
      const totalW = compVars.reduce((s, v) => s + v.weight, 0);
      if (totalW > 0) {
        compVars.forEach((v) => {
          const addL = (v.weight / totalW) * Number(comp.litros);
          varLitersMap.set(v.variedad, (varLitersMap.get(v.variedad) || 0) + addL);
        });
      }
    });
    const totalVarL = Array.from(varLitersMap.values()).reduce((s, n) => s + n, 0);
    if (totalVarL <= 0) {
      return { porcentajesVariedades: fallbackVars, tipoVino: fallbackTipo };
    }
    const pcts = normalizeVarietyPercentages(
      Array.from(varLitersMap.entries()).map(([variedad, litros]) => ({
        variedad,
        litros,
        porcentaje: 0,
      }))
    ).map((v) => ({ variedad: v.variedad, porcentaje: v.porcentaje }));
    return {
      porcentajesVariedades: pcts,
      tipoVino: inferTipoVinoFromVarieties(pcts),
    };
  };

  const getFirstOtherTankId = (
    origenId: string,
    excludeIds: string[] = [],
    preferredSnapshots?: Map<string, TankReplaySnapshot>
  ): string => {
    const snaps = preferredSnapshots || formSnapshotsAtDate;
    const candidate =
      sortedDepositos.find(
        (d) =>
          d.id !== origenId &&
          !excludeIds.includes(d.id) &&
          (Number(d.capacidadLitros) || 0) > cleanTankLiters(snaps.get(d.id)?.litros ?? d.litrosActuales)
      ) ||
      sortedDepositos.find((d) => d.id !== origenId && !excludeIds.includes(d.id)) ||
      sortedDepositos.find((d) => d.id !== origenId);
    return candidate?.id || '';
  };

  const getSuggestedBlendPartnerId = (
    origenId: string,
    origenTipo: TipoVino | undefined,
    snaps: Map<string, TankReplaySnapshot>
  ): string => {
    const sameTypeWithWine = sortedDepositos.find((d) => {
      if (d.id === origenId) return false;
      const snap = snaps.get(d.id);
      return Boolean(snap && snap.litros > 0 && origenTipo && snap.tipoVino === origenTipo);
    });
    if (sameTypeWithWine) return sameTypeWithWine.id;
    const anyWithWine = sortedDepositos.find((d) => {
      if (d.id === origenId) return false;
      const snap = snaps.get(d.id);
      return Boolean(snap && snap.litros > 0);
    });
    return anyWithWine?.id || getFirstOtherTankId(origenId, [], snaps);
  };

  // Regularize filter dropdowns cleanly when entries or tanks are removed
  useEffect(() => {
    if (
      selectedOperacionFilter &&
      !elaboraciones.some((el) => el.operacionRealizada === selectedOperacionFilter)
    ) {
      setSelectedOperacionFilter('');
    }
  }, [elaboraciones, selectedOperacionFilter]);

  useEffect(() => {
    if (
      selectedDepositoFilter &&
      !depositos.some((d) => d.id === selectedDepositoFilter)
    ) {
      setSelectedDepositoFilter('');
    }
  }, [depositos, selectedDepositoFilter]);

  const availableOperacionesFiltro = useMemo(
    () =>
      OPERACIONES_FILTRO.filter((op) =>
        elaboraciones.some((el) => el.operacionRealizada === op)
      ),
    [elaboraciones]
  );

  const lastHandledOpenRef = useRef<string | null>(null);

  useEffect(() => {
    if (preselectedDepositoId) {
      setSelectedDepositoFilter(preselectedDepositoId);
    }
    if (initialOpenModal) {
      const openKey = `${initialOpenModal}-${preselectedDepositoId || ''}`;
      if (lastHandledOpenRef.current !== openKey) {
        lastHandledOpenRef.current = openKey;
        handleOpenAddModal(preselectedDepositoId);
      }
    } else {
      lastHandledOpenRef.current = null;
    }
  }, [initialOpenModal, preselectedDepositoId]);

  const handleOpenAddModal = (depId?: string) => {
    setFormError(null);
    setEditingElaboracion(null);
    const chosenDepId = depId || selectedDepositoFilter || sortedDepositos[0]?.id || '1';
    const today = getLocalIsoDate();
    const todaySnaps = getReplayAtDate(today);
    const meta = getTankCurrentMetadata(chosenDepId, today, undefined, todaySnaps);
    const defaultLitros = meta.litros;
    const firstDestId = getFirstOtherTankId(chosenDepId, [], todaySnaps);
    const blendPartnerId = getSuggestedBlendPartnerId(
      chosenDepId,
      meta.hasRealVarieties ? meta.tipoVino : undefined,
      todaySnaps
    );

    setFormData({
      fecha: today,
      depositoOrigenId: chosenDepId,
      depositoDestinoId: firstDestId,
      destinoTipo: 'mismo_deposito',
      cantidadLitros: defaultLitros,
      operacionRealizada: 'Battonage sobre lías finas',
      tipoVino: meta.tipoVino,
      anada: meta.anada,
      gradoAlcoholico: meta.gradoAlcoholico,
      tieneMerma: false,
      mermaLitros: 0,
      sulfitadoMlL: '',
      sulfitadoConcentracion: '',
      cantidadSulfitado: '',
      detalleCorreccion: '',
      identificacionVino: meta.identificacionVino,
      observaciones: '',
      bagazoKg: estimateBagazoDescubeKg(chosenDepId, defaultLitros, entradasUva, elaboraciones),
      porcentajesVariedades: meta.porcentajesVariedades,
    });
    setMultiDestinos([
      {
        depositoDestinoId: firstDestId,
        cantidadLitros: defaultLitros,
        identificacionVino: meta.identificacionVino,
      },
    ]);
    setMezclaComponentes([
      { depositoId: chosenDepId, litros: defaultLitros },
      ...(blendPartnerId ? [{ depositoId: blendPartnerId, litros: 0 }] : []),
    ]);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (elab: ElaboracionRegistro) => {
    setFormError(null);
    setEditingElaboracion(elab);
    const parsedBagazo = parseBagazoKgFromObservaciones(elab.observaciones);
    const editSnaps = getReplayAtDate(elab.fecha, elab.id);
    const origenMeta = getTankCurrentMetadata(elab.depositoOrigenId, elab.fecha, elab.id, editSnaps);
    const hasMix = Boolean(elab.mezclaComponentes && elab.mezclaComponentes.length > 0);
    const validDestId =
      elab.destinoTipo === 'deposito'
        ? elab.depositoDestinoId && (hasMix || elab.depositoDestinoId !== elab.depositoOrigenId)
          ? elab.depositoDestinoId
          : getFirstOtherTankId(elab.depositoOrigenId, [], editSnaps)
        : elab.depositoDestinoId || elab.depositoOrigenId;
    const existingMerma = Number(elab.mermaLitros) || 0;

    setFormData({
      fecha: elab.fecha,
      depositoOrigenId: elab.depositoOrigenId,
      depositoDestinoId: validDestId,
      destinoTipo: elab.destinoTipo,
      cantidadLitros: elab.cantidadLitros,
      operacionRealizada: elab.operacionRealizada,
      tipoVino: elab.tipoVino || origenMeta.tipoVino,
      anada: elab.anada || origenMeta.anada,
      gradoAlcoholico: elab.gradoAlcoholico ?? origenMeta.gradoAlcoholico,
      tieneMerma: existingMerma > 0,
      mermaLitros: existingMerma,
      sulfitadoMlL: parseSulfitadoMlL(elab.cantidadSulfitado),
      sulfitadoConcentracion: elab.sulfitadoConcentracion || '',
      cantidadSulfitado: elab.cantidadSulfitado || '',
      detalleCorreccion: elab.detalleCorreccion || '',
      identificacionVino: elab.identificacionVino || origenMeta.identificacionVino || '',
      observaciones: stripBagazoTag(elab.observaciones),
      bagazoKg:
        parsedBagazo ??
        estimateBagazoDescubeKg(elab.depositoOrigenId, elab.cantidadLitros, entradasUva, elaboraciones),
      porcentajesVariedades: [...elab.porcentajesVariedades],
    });
    setMultiDestinos([]);
    setMezclaComponentes(
      elab.mezclaComponentes && elab.mezclaComponentes.length > 0
        ? elab.mezclaComponentes.map((c) => ({ ...c }))
        : [{ depositoId: elab.depositoOrigenId, litros: elab.cantidadLitros }]
    );
    setIsModalOpen(true);
  };

  const handleOrigenChange = (depId: string) => {
    const meta = getTankCurrentMetadata(
      depId,
      formData.fecha,
      editingElaboracion?.id,
      formSnapshotsAtDate
    );
    const nextLitros = meta.litros;
    const nextWineId = meta.identificacionVino;
    const nextDestId =
      formData.depositoDestinoId && formData.depositoDestinoId !== depId
        ? formData.depositoDestinoId
        : getFirstOtherTankId(depId, [], formSnapshotsAtDate);

    setFormData((prev) => ({
      ...prev,
      depositoOrigenId: depId,
      depositoDestinoId: nextDestId,
      cantidadLitros:
        prev.operacionRealizada === 'Ensamblaje / Coupage' ? prev.cantidadLitros : nextLitros,
      identificacionVino: nextWineId,
      porcentajesVariedades: meta.porcentajesVariedades,
      tipoVino: meta.tipoVino,
      anada: meta.anada,
      gradoAlcoholico: meta.gradoAlcoholico,
      bagazoKg: estimateBagazoDescubeKg(depId, nextLitros, entradasUva, elaboraciones),
    }));

    if (!editingElaboracion) {
      setMultiDestinos((prev) =>
        (prev.length > 0
          ? prev
          : [{ depositoDestinoId: nextDestId, cantidadLitros: nextLitros, identificacionVino: nextWineId }]
        ).map((item, idx) => ({
          ...item,
          depositoDestinoId:
            item.depositoDestinoId && item.depositoDestinoId !== depId
              ? item.depositoDestinoId
              : getFirstOtherTankId(depId, [], formSnapshotsAtDate),
          cantidadLitros: idx === 0 && prev.length <= 1 ? nextLitros : item.cantidadLitros,
          identificacionVino: prev.length <= 1 ? nextWineId : item.identificacionVino || nextWineId,
        }))
      );
    }
  };

  const handleFechaChange = (nextFecha: string) => {
    const nextSnaps = getReplayAtDate(nextFecha, editingElaboracion?.id);
    if (!editingElaboracion && formData.operacionRealizada === 'Ensamblaje / Coupage') {
      const primaryComp =
        mezclaComponentes.find((c) => c.depositoId && Number(c.litros) > 0) ||
        mezclaComponentes[0];
      const primaryMeta = primaryComp?.depositoId
        ? getTankCurrentMetadata(primaryComp.depositoId, nextFecha, undefined, nextSnaps)
        : null;
      const blended = computeBlendVarietiesAndTipo(
        mezclaComponentes,
        primaryMeta?.porcentajesVariedades || formData.porcentajesVariedades,
        primaryMeta?.tipoVino || formData.tipoVino,
        nextSnaps
      );
      setFormData((prev) => ({
        ...prev,
        fecha: nextFecha,
        porcentajesVariedades: blended.porcentajesVariedades,
        tipoVino: blended.tipoVino,
      }));
      return;
    }

    if (!editingElaboracion && formData.depositoOrigenId) {
      const meta = getTankCurrentMetadata(formData.depositoOrigenId, nextFecha, undefined, nextSnaps);
      setFormData((prev) => ({
        ...prev,
        fecha: nextFecha,
        porcentajesVariedades: meta.hasRealVarieties
          ? meta.porcentajesVariedades
          : prev.porcentajesVariedades,
        tipoVino: meta.hasRealVarieties ? meta.tipoVino : prev.tipoVino,
        anada: meta.hasRealVarieties ? meta.anada : prev.anada,
        gradoAlcoholico: meta.hasRealVarieties ? meta.gradoAlcoholico : prev.gradoAlcoholico,
        identificacionVino: meta.identificacionVino || prev.identificacionVino,
      }));
      return;
    }

    setFormData((prev) => ({ ...prev, fecha: nextFecha }));
  };

  const handleAddDestinoRow = () => {
    const isMixOp = formData.operacionRealizada === 'Ensamblaje / Coupage';
    const usedIds = multiDestinos.map((d) => d.depositoDestinoId).filter(Boolean);
    const nextId = isMixOp
      ? sortedDepositos.find((d) => !usedIds.includes(d.id))?.id || sortedDepositos[0]?.id || ''
      : getFirstOtherTankId(formData.depositoOrigenId, usedIds, formSnapshotsAtDate);
    const origSnapLiters = cleanTankLiters(
      formSnapshotsAtDate.get(formData.depositoOrigenId)?.litros || 0
    );
    const totalAvailable = isMixOp
      ? mezclaComponentes.reduce((s, c) => s + (Number(c.litros) || 0), 0)
      : origSnapLiters;
    const assignedSoFar = multiDestinos.reduce((sum, d) => sum + (Number(d.cantidadLitros) || 0), 0);
    const remaining = Math.max(0, Math.round((totalAvailable - assignedSoFar) * 100) / 100);

    const nextRows = [
      ...multiDestinos,
      {
        depositoDestinoId: nextId,
        cantidadLitros: remaining,
        identificacionVino: formData.identificacionVino || '',
      },
    ];
    setMultiDestinos(nextRows);
    const nextSum = nextRows.reduce((sum, r) => sum + (Number(r.cantidadLitros) || 0), 0);
    if (!isMixOp && nextSum > 0) {
      setFormData((prev) => ({ ...prev, cantidadLitros: nextSum }));
    }
  };

  const handleRemoveDestinoRow = (idx: number) => {
    if (multiDestinos.length <= 1) return;
    const nextRows = multiDestinos.filter((_, i) => i !== idx);
    setMultiDestinos(nextRows);
    if (formData.operacionRealizada !== 'Ensamblaje / Coupage') {
      const nextSum = nextRows.reduce((sum, r) => sum + (Number(r.cantidadLitros) || 0), 0);
      setFormData((prev) => ({ ...prev, cantidadLitros: nextSum }));
    }
  };

  const handleSplitDestinosEqually = () => {
    if (multiDestinos.length === 0) return;
    const isMixOp = formData.operacionRealizada === 'Ensamblaje / Coupage';
    const origSnapLiters = cleanTankLiters(
      formSnapshotsAtDate.get(formData.depositoOrigenId)?.litros || 0
    );
    const totalToSplit = isMixOp
      ? mezclaComponentes.reduce((s, c) => s + (Number(c.litros) || 0), 0)
      : origSnapLiters > 0
      ? origSnapLiters
      : formData.cantidadLitros;
    if (totalToSplit <= 0) return;

    const count = multiDestinos.length;
    const perTank = Math.floor(totalToSplit / count);
    const remainder = Math.round((totalToSplit - perTank * count) * 100) / 100;
    const nextRows = multiDestinos.map((item, idx) => ({
      ...item,
      cantidadLitros: perTank + (idx === 0 ? remainder : 0),
    }));
    setMultiDestinos(nextRows);
    setFormData((prev) => ({ ...prev, cantidadLitros: totalToSplit }));
  };

  const syncMixUpdates = (nextMix: MezclaComponenteItem[], refreshMetaFromPrimary = false) => {
    setMezclaComponentes(nextMix);
    const valid = nextMix.filter((r) => Boolean(r.depositoId) && Number(r.litros) > 0);
    const totalMix = nextMix.reduce((sum, r) => sum + (Number(r.litros) || 0), 0);
    const primaryComp =
      valid.length > 0
        ? [...valid].sort((a, b) => Number(b.litros) - Number(a.litros))[0]
        : nextMix.find((r) => Boolean(r.depositoId));
    const effectiveOrigenId = primaryComp?.depositoId || formData.depositoOrigenId;
    const primaryMeta = primaryComp?.depositoId
      ? getTankCurrentMetadata(
          primaryComp.depositoId,
          formData.fecha,
          editingElaboracion?.id,
          formSnapshotsAtDate
        )
      : null;
    const blended = computeBlendVarietiesAndTipo(
      nextMix,
      primaryMeta?.porcentajesVariedades || formData.porcentajesVariedades,
      primaryMeta?.tipoVino || formData.tipoVino,
      formSnapshotsAtDate
    );

    setFormData((prev) => ({
      ...prev,
      depositoOrigenId: effectiveOrigenId,
      cantidadLitros: totalMix,
      porcentajesVariedades: blended.porcentajesVariedades,
      tipoVino: blended.tipoVino,
      ...(refreshMetaFromPrimary && primaryMeta
        ? {
            anada: primaryMeta.anada,
            gradoAlcoholico: primaryMeta.gradoAlcoholico,
            identificacionVino: prev.identificacionVino || primaryMeta.identificacionVino,
          }
        : {}),
    }));
    if (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length === 1) {
      setMultiDestinos([{ ...multiDestinos[0], cantidadLitros: totalMix }]);
    }
  };

  const handleAddMixRow = () => {
    const usedIds = mezclaComponentes.map((c) => c.depositoId).filter(Boolean);
    const nextCandidate =
      sortedDepositos.find(
        (d) =>
          !usedIds.includes(d.id) &&
          getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate) > 0 &&
          formSnapshotsAtDate.get(d.id)?.tipoVino === formData.tipoVino
      ) ||
      sortedDepositos.find(
        (d) =>
          !usedIds.includes(d.id) &&
          getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate) > 0
      ) ||
      sortedDepositos.find((d) => !usedIds.includes(d.id)) ||
      sortedDepositos[0];
    if (!nextCandidate) return;
    const defaultLiters = getTankLitersAtDate(nextCandidate, formData.fecha, formSnapshotsAtDate);
    syncMixUpdates(
      [
        ...mezclaComponentes,
        { depositoId: nextCandidate.id, litros: defaultLiters },
      ],
      true
    );
  };

  const handleRemoveMixRow = (idx: number) => {
    if (mezclaComponentes.length <= 1) return;
    syncMixUpdates(mezclaComponentes.filter((_, i) => i !== idx), true);
  };

  // Real-time volume validation: amber unused-liters warnings + hard blocking errors when exceeding tank stock
  const volumeValidation = useMemo(() => {
    const blockingErrors: string[] = [];
    const warnings: string[] = [];
    const isPastaEntry = formData.operacionRealizada === 'Encubado pasta (Despalillado)';
    const isMixMode = formData.operacionRealizada === 'Ensamblaje / Coupage';
    const isLegacyLoss = formData.destinoTipo === 'merma_limpieza';
    const mermaOut =
      formData.tieneMerma && !isLegacyLoss
        ? Math.max(0, Number(formData.mermaLitros) || 0)
        : 0;

    let hasBlancoTintoMix = false;

    const tankLabel = (depId: string): string => {
      const d = depositos.find((x) => x.id === depId);
      return d ? `${d.codigo} - ${d.nombre}` : depId;
    };

    if (isPastaEntry) {
      return { blockingErrors, warnings, hasBlancoTintoMix };
    }

    if (isMixMode) {
      const validMix = mezclaComponentes.filter(
        (c) => Boolean(c.depositoId) && Number(c.litros) > 0
      );
      const drawnByTank = new Map<string, number>();
      const typesPresent = new Set<TipoVino>();
      validMix.forEach((c) => {
        drawnByTank.set(
          c.depositoId,
          cleanTankLiters((drawnByTank.get(c.depositoId) || 0) + Number(c.litros))
        );
        const snap = formSnapshotsAtDate.get(c.depositoId);
        if (snap && snap.litros > 0 && snap.tipoVino) {
          typesPresent.add(snap.tipoVino);
        }
      });
      hasBlancoTintoMix = typesPresent.has('Blanco') && typesPresent.has('Tinto');

      if (mermaOut > 0) {
        const mermaTankId = validMix[0]?.depositoId || formData.depositoOrigenId;
        if (mermaTankId) {
          drawnByTank.set(
            mermaTankId,
            cleanTankLiters((drawnByTank.get(mermaTankId) || 0) + mermaOut)
          );
        }
      }

      drawnByTank.forEach((drawn, tankId) => {
        const avail = cleanTankLiters(formSnapshotsAtDate.get(tankId)?.litros || 0);
        if (avail <= 0.01 && drawn > 0.01) {
          blockingErrors.push(
            `El depósito ${tankLabel(tankId)} está vacío (0 L) en la fecha ${formData.fecha}. No se pueden extraer ${formatLitersEs(drawn)} L.`
          );
        } else if (drawn > avail + 0.01) {
          blockingErrors.push(
            `El depósito ${tankLabel(tankId)} solo dispone de ${formatLitersEs(avail)} L en esta fecha, pero indicas ${formatLitersEs(drawn)} L (exceso de ${formatLitersEs(drawn - avail)} L).`
          );
        } else if (avail > 0.01 && avail - drawn > 0.01) {
          warnings.push(
            `Quedan ${formatLitersEs(avail - drawn)} L sin usar en el depósito ${tankLabel(tankId)} (disponibles: ${formatLitersEs(avail)} L · utilizados: ${formatLitersEs(drawn)} L).`
          );
        }
      });

      if (formData.destinoTipo === 'deposito' && !editingElaboracion) {
        const totalMix = validMix.reduce((sum, c) => sum + Number(c.litros), 0);
        const totalAssigned = multiDestinos
          .filter((d) => Boolean(d.depositoDestinoId) && Number(d.cantidadLitros) > 0)
          .reduce((sum, d) => sum + Number(d.cantidadLitros), 0);
        if (totalMix > 0.01 && totalAssigned > totalMix + 0.01) {
          blockingErrors.push(
            `Los litros asignados a destino (${formatLitersEs(totalAssigned)} L) superan el total de la mezcla (${formatLitersEs(totalMix)} L) en ${formatLitersEs(totalAssigned - totalMix)} L.`
          );
        } else if (totalMix > 0.01 && totalMix - totalAssigned > 0.01) {
          warnings.push(
            `Quedan ${formatLitersEs(totalMix - totalAssigned)} L de la mezcla sin asignar a ningún depósito destino.`
          );
        }
      }

      return { blockingErrors, warnings, hasBlancoTintoMix };
    }

    // Standard single-origin mode
    const originId = formData.depositoOrigenId;
    if (!originId) return { blockingErrors, warnings, hasBlancoTintoMix };
    const avail = cleanTankLiters(formSnapshotsAtDate.get(originId)?.litros || 0);
    const qty = Math.max(0, Number(formData.cantidadLitros) || 0);

    if (formData.destinoTipo === 'deposito' && !editingElaboracion) {
      const totalDest = multiDestinos
        .filter(
          (d) =>
            Boolean(d.depositoDestinoId) &&
            d.depositoDestinoId !== originId &&
            Number(d.cantidadLitros) > 0
        )
        .reduce((sum, d) => sum + Number(d.cantidadLitros), 0);
      const usedOut = cleanTankLiters(totalDest + mermaOut);

      if (avail <= 0.01 && usedOut > 0.01) {
        blockingErrors.push(
          `El depósito ${tankLabel(originId)} está vacío (0 L) en la fecha ${formData.fecha}. No se pueden mover ${formatLitersEs(usedOut)} L.`
        );
      } else if (usedOut > avail + 0.01) {
        blockingErrors.push(
          `El depósito ${tankLabel(originId)} solo dispone de ${formatLitersEs(avail)} L en esta fecha, pero intentas sacar ${formatLitersEs(usedOut)} L (exceso de ${formatLitersEs(usedOut - avail)} L).`
        );
      } else if (avail > 0.01 && usedOut > 0.01 && avail - usedOut > 0.01) {
        warnings.push(
          `Quedan ${formatLitersEs(avail - usedOut)} L sin usar en el depósito ${tankLabel(originId)} (disponibles: ${formatLitersEs(avail)} L · utilizados: ${formatLitersEs(usedOut)} L).`
        );
      }
    } else if (formData.destinoTipo === 'mismo_deposito') {
      if (avail <= 0.01 && (qty > 0.01 || mermaOut > 0.01)) {
        blockingErrors.push(
          `El depósito ${tankLabel(originId)} está vacío (0 L) en la fecha ${formData.fecha}.`
        );
      } else {
        if (qty > avail + 0.01) {
          blockingErrors.push(
            `El depósito ${tankLabel(originId)} solo dispone de ${formatLitersEs(avail)} L en esta fecha, pero indicas ${formatLitersEs(qty)} L (exceso de ${formatLitersEs(qty - avail)} L).`
          );
        }
        if (mermaOut > avail + 0.01) {
          blockingErrors.push(
            `La merma (${formatLitersEs(mermaOut)} L) supera el contenido disponible del depósito ${tankLabel(originId)} (${formatLitersEs(avail)} L).`
          );
        }
        if (
          blockingErrors.length === 0 &&
          avail > 0.01 &&
          qty > 0.01 &&
          avail - qty > 0.01
        ) {
          warnings.push(
            `Quedan ${formatLitersEs(avail - qty)} L sin usar en el depósito ${tankLabel(originId)} (disponibles: ${formatLitersEs(avail)} L · aplicados: ${formatLitersEs(qty)} L).`
          );
        }
      }
    } else {
      // embotellado, edit-mode deposito transfer, or legacy merma_limpieza
      const usedOut = cleanTankLiters(qty + (isLegacyLoss ? 0 : mermaOut));
      if (avail <= 0.01 && usedOut > 0.01) {
        blockingErrors.push(
          `El depósito ${tankLabel(originId)} está vacío (0 L) en la fecha ${formData.fecha}.`
        );
      } else if (usedOut > avail + 0.01) {
        blockingErrors.push(
          `El depósito ${tankLabel(originId)} solo dispone de ${formatLitersEs(avail)} L en esta fecha, pero intentas utilizar ${formatLitersEs(usedOut)} L (exceso de ${formatLitersEs(usedOut - avail)} L).`
        );
      } else if (avail > 0.01 && usedOut > 0.01 && avail - usedOut > 0.01) {
        warnings.push(
          `Quedan ${formatLitersEs(avail - usedOut)} L sin usar en el depósito ${tankLabel(originId)} (disponibles: ${formatLitersEs(avail)} L · utilizados: ${formatLitersEs(usedOut)} L).`
        );
      }
    }

    return { blockingErrors, warnings, hasBlancoTintoMix };
  }, [
    formData,
    mezclaComponentes,
    multiDestinos,
    formSnapshotsAtDate,
    depositos,
    editingElaboracion,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isMixMode = formData.operacionRealizada === 'Ensamblaje / Coupage';

    const validMix: MezclaComponenteItem[] = isMixMode
      ? mezclaComponentes
          .filter((c) => Boolean(c.depositoId) && Number(c.litros) > 0)
          .map((c) => ({ depositoId: c.depositoId, litros: Number(c.litros) }))
      : [];

    if (isMixMode && validMix.length === 0) {
      setFormError('Añade al menos un depósito con litros > 0 para realizar el ensamblaje.');
      return;
    }

    const effectiveOrigenId = isMixMode ? validMix[0].depositoId : formData.depositoOrigenId;
    if (!effectiveOrigenId) {
      setFormError('Selecciona el depósito de origen.');
      return;
    }

    if (formData.tieneMerma && !(Number(formData.mermaLitros) > 0)) {
      setFormError('Introduce los litros perdidos por merma (mayores que 0).');
      return;
    }

    if (volumeValidation.blockingErrors.length > 0) {
      setFormError(volumeValidation.blockingErrors[0]);
      return;
    }

    if (formData.operacionRealizada === 'Sulfitado') {
      const mlVal = Number(formData.sulfitadoMlL.replace(',', '.'));
      if (!Number.isFinite(mlVal) || mlVal <= 0) {
        setFormError('Introduce la cantidad de sulfitado añadida en ml por litro.');
        return;
      }
      if (!formData.sulfitadoConcentracion.trim()) {
        setFormError('Indica la concentración del sulfuroso añadido.');
        return;
      }
    }

    const {
      bagazoKg,
      observaciones,
      identificacionVino,
      depositoDestinoId: singleDepositoDestinoId,
      cantidadLitros: singleCantidadLitros,
      tieneMerma,
      mermaLitros,
      sulfitadoMlL,
      sulfitadoConcentracion,
      cantidadSulfitado: _ignoredSulf,
      ...restBase
    } = formData;
    const baseObs = stripBagazoTag(observaciones);
    const cleanWineId = identificacionVino.trim() || undefined;
    const cleanMerma = tieneMerma && Number(mermaLitros) > 0 ? Number(mermaLitros) : undefined;
    const cleanSulfitado =
      restBase.operacionRealizada === 'Sulfitado'
        ? `${sulfitadoMlL.trim().replace(',', '.')} ml/L`
        : undefined;
    const cleanConcentracion =
      restBase.operacionRealizada === 'Sulfitado'
        ? sulfitadoConcentracion.trim() || undefined
        : undefined;
    const cleanMix = validMix.length > 0 ? validMix : undefined;

    if (!editingElaboracion && restBase.destinoTipo === 'deposito') {
      const validDestinos: ElaboracionDestinoItem[] = multiDestinos
        .filter(
          (d) =>
            d.depositoDestinoId &&
            (isMixMode || d.depositoDestinoId !== effectiveOrigenId) &&
            Number(d.cantidadLitros) > 0
        )
        .map((d) => ({
          depositoDestinoId: d.depositoDestinoId,
          cantidadLitros: Number(d.cantidadLitros),
          identificacionVino: d.identificacionVino.trim() || cleanWineId,
        }));

      if (validDestinos.length === 0) {
        setFormError(
          isMixMode
            ? 'Selecciona al menos un depósito destino con litros > 0 para el ensamblaje.'
            : 'Selecciona al menos un depósito destino distinto al de origen y con litros > 0.'
        );
        return;
      }

      const finalObs =
        restBase.operacionRealizada === 'Descube/Prensado' && restBase.tipoVino === 'Tinto' && bagazoKg > 0
          ? [baseObs, `Bagazo de prensado: ${Math.round(bagazoKg)} kg`].filter(Boolean).join(' · ')
          : baseObs || undefined;

      setFormError(null);
      addElaboracionMulti(
        {
          ...restBase,
          depositoOrigenId: effectiveOrigenId,
          mermaLitros: cleanMerma,
          cantidadSulfitado: cleanSulfitado,
          sulfitadoConcentracion: cleanConcentracion,
          mezclaComponentes: cleanMix,
          observaciones: finalObs,
        },
        validDestinos
      );
      setIsModalOpen(false);
      return;
    }

    const effectiveCantidad =
      cleanMix && cleanMix.length > 0
        ? cleanMix.reduce((s, c) => s + c.litros, 0)
        : singleCantidadLitros;

    const rest = {
      ...restBase,
      depositoOrigenId: effectiveOrigenId,
      depositoDestinoId: singleDepositoDestinoId,
      cantidadLitros: effectiveCantidad,
      mermaLitros: cleanMerma,
      cantidadSulfitado: cleanSulfitado,
      sulfitadoConcentracion: cleanConcentracion,
      mezclaComponentes: cleanMix,
    };

    if (effectiveCantidad <= 0) {
      setFormError('La cantidad en litros debe ser mayor que 0.');
      return;
    }

    if (
      rest.destinoTipo === 'deposito' &&
      (!rest.depositoDestinoId || (!isMixMode && rest.depositoDestinoId === effectiveOrigenId))
    ) {
      setFormError(
        isMixMode
          ? 'Selecciona un depósito destino válido para el ensamblaje.'
          : 'El depósito destino debe ser distinto al depósito de origen.'
      );
      return;
    }

    const finalObs =
      rest.operacionRealizada === 'Descube/Prensado' && rest.tipoVino === 'Tinto' && bagazoKg > 0
        ? [baseObs, `Bagazo de prensado: ${Math.round(bagazoKg)} kg`].filter(Boolean).join(' · ')
        : baseObs || undefined;

    const payload = {
      ...rest,
      identificacionVino: cleanWineId,
      observaciones: finalObs,
    };

    setFormError(null);
    if (editingElaboracion) {
      updateElaboracion(editingElaboracion.id, payload);
    } else {
      addElaboracion(payload);
    }
    setIsModalOpen(false);
  };

  const handleDelete = (el: ElaboracionRegistro) => {
    setDeleteConfirm({
      isOpen: true,
      elabId: el.id,
      details: `${el.id} - ${el.operacionRealizada} en Depósito ${el.depositoOrigenId} (${el.cantidadLitros} L)`,
    });
  };

  const confirmDelete = () => {
    const deletedId = deleteConfirm.elabId;
    deleteElaboracion(deletedId);
    if (editingElaboracion?.id === deletedId) {
      setIsModalOpen(false);
      setEditingElaboracion(null);
    }
    setDeleteConfirm({ ...deleteConfirm, isOpen: false });
  };

  // Filtered and chronologically sorted list (most recent date on top)
  const filteredElaboraciones = useMemo(() => {
    return elaboraciones
      .filter((el) => {
        const wineId = resolveElaboracionWineId(el, depositos);
        const q = searchTerm.toLowerCase();
        const matchesSearch =
          !q ||
          el.id.toLowerCase().includes(q) ||
          wineId.toLowerCase().includes(q) ||
          el.operacionRealizada.toLowerCase().includes(q) ||
          el.depositoOrigenId.toLowerCase().includes(q) ||
          (el.depositoDestinoId && el.depositoDestinoId.toLowerCase().includes(q)) ||
          Boolean(el.mezclaComponentes?.some((c) => c.depositoId.toLowerCase().includes(q))) ||
          (el.observaciones && el.observaciones.toLowerCase().includes(q));

        const matchesDep =
          !selectedDepositoFilter ||
          el.depositoOrigenId === selectedDepositoFilter ||
          el.depositoDestinoId === selectedDepositoFilter ||
          Boolean(el.mezclaComponentes?.some((c) => c.depositoId === selectedDepositoFilter));
        const matchesOp = !selectedOperacionFilter || el.operacionRealizada === selectedOperacionFilter;

        return matchesSearch && matchesDep && matchesOp;
      })
      .sort(
        (a, b) =>
          (b.fecha || '').localeCompare(a.fecha || '') ||
          (b.fechaRegistro || '').localeCompare(a.fechaRegistro || '')
      );
  }, [elaboraciones, depositos, searchTerm, selectedDepositoFilter, selectedOperacionFilter]);

  return (
    <div className="space-y-6">
      {/* Top Banner and Actions */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-stone-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-serif-wine text-stone-900">
            Elaboración
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Encubados de vendimia, fin FA, descube/prensado, trasiegos, battonage, clarificación, sulfitado y correcciones.
          </p>
        </div>

        <button
          onClick={() => handleOpenAddModal()}
          className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-900 hover:bg-rose-800 active:scale-[0.98] text-white rounded-xl text-sm font-semibold shadow-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nueva Práctica Enológica</span>
        </button>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por ID de vino, operación o depósito..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-rose-800/20"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedDepositoFilter}
            onChange={(e) => setSelectedDepositoFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-stone-300 rounded-xl bg-white text-stone-700"
          >
            <option value="">Todos los Depósitos</option>
            {sortedDepositos.map((d) => (
              <option key={d.id} value={d.id}>
                {d.codigo} ({d.nombre})
              </option>
            ))}
          </select>

          <select
            value={selectedOperacionFilter}
            onChange={(e) => setSelectedOperacionFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-stone-300 rounded-xl bg-white text-stone-700"
          >
            <option value="">Todas las Operaciones</option>
            {availableOperacionesFiltro.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
          <span className="text-xs text-stone-500 whitespace-nowrap">
            {filteredElaboraciones.length} registros
          </span>
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden space-y-3">
        {filteredElaboraciones.map((elab) => {
          const origenDep = depositos.find((d) => d.id === elab.depositoOrigenId);
          const wineId = resolveElaboracionWineId(elab, depositos);
          return (
            <div
              key={elab.id}
              className="bg-white rounded-2xl border border-stone-200 shadow-xs p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                    <span className="text-[11px] font-semibold text-stone-400 tabular-nums">
                      {elab.fecha} · Añada {elab.anada || origenDep?.anoCosecha || elab.fecha.slice(0, 4)} ·{' '}
                      {elab.gradoAlcoholico !== undefined ? `${elab.gradoAlcoholico}% vol` : '—'}
                    </span>
                    {wineId && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-950 font-mono text-[11px] font-bold">
                        ID: {wineId}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-base text-rose-900 mt-0.5">
                    {elab.operacionRealizada}
                  </h3>
                </div>
                <span className="text-sm font-bold text-stone-900 tabular-nums shrink-0 bg-stone-100 px-2.5 py-1 rounded-xl">
                  {elab.cantidadLitros.toLocaleString('es-ES')} {isPastaKgElab(elab) ? 'kg pasta' : 'L'}
                </span>
              </div>

              {(elab.operacionRealizada === 'Sulfitado' && elab.cantidadSulfitado) ||
              (elab.operacionRealizada === 'Correcciones' && elab.detalleCorreccion) ? (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-950">
                  {elab.operacionRealizada === 'Sulfitado'
                    ? `Dosis: ${elab.cantidadSulfitado}${
                        elab.sulfitadoConcentracion ? ` · Conc.: ${elab.sulfitadoConcentracion}` : ''
                      }`
                    : elab.detalleCorreccion}
                </div>
              ) : elab.observaciones ? (
                <div className="p-2 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-stone-600">
                  {elab.observaciones}
                </div>
              ) : null}

              {elab.mezclaComponentes && elab.mezclaComponentes.length > 0 && (
                <div className="p-2 rounded-xl bg-indigo-50/70 border border-indigo-200 text-[11px] font-semibold text-indigo-950">
                  Mezcla:{' '}
                  {elab.mezclaComponentes
                    .map((c) => `Dep. ${c.depositoId} (${c.litros.toLocaleString('es-ES')} L)`)
                    .join(' + ')}
                </div>
              )}

              {(Number(elab.mermaLitros) || 0) > 0 && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">
                  Merma registrada: -{Number(elab.mermaLitros).toLocaleString('es-ES')} L
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-stone-900 bg-indigo-50 text-indigo-900 px-2.5 py-1 rounded-lg border border-indigo-200">
                  <Droplet className="w-3.5 h-3.5 text-indigo-600" />
                  {elab.mezclaComponentes && elab.mezclaComponentes.length > 0
                    ? `Mezcla: ${elab.mezclaComponentes.map((c) => c.depositoId).join(' + ')}`
                    : elab.depositoOrigenId}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-stone-400" />
                {elab.operacionRealizada === 'Entrada mosto (Prensa)' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                    Procedencia: Prensa
                  </span>
                ) : elab.operacionRealizada === 'Encubado pasta (Despalillado)' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 font-semibold border border-rose-200">
                    Origen: Despalillado (-4% raspón)
                  </span>
                ) : elab.destinoTipo === 'mismo_deposito' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-stone-100 text-stone-700 font-medium">
                    Mismo depósito
                  </span>
                ) : elab.destinoTipo === 'deposito' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-semibold border border-indigo-200">
                    {elab.depositoDestinoId}
                  </span>
                ) : elab.destinoTipo === 'embotellado' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                    Salida a Embotellado
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg bg-stone-100 text-stone-500">
                    Merma / Limpieza
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 tabular-nums">
                <div className="flex flex-wrap gap-1">
                  {elab.porcentajesVariedades.map((v, i) => (
                    <span key={i} className="px-2 py-0.5 bg-stone-100 rounded-md text-stone-700">
                      {v.variedad} {v.porcentaje}%
                    </span>
                  ))}
                </div>
                {(() => {
                  const tv = elab.tipoVino || inferTipoVinoFromVarieties(elab.porcentajesVariedades);
                  return (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${TIPO_VINO_THEME[tv].badge}`}
                    >
                      {tv}
                    </span>
                  );
                })()}
              </div>

              <div className="pt-2 border-t border-stone-100 flex items-center gap-2">
                <button
                  onClick={() => handleOpenEditModal(elab)}
                  className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 rounded-xl cursor-pointer"
                >
                  <Edit2 className="w-4 h-4" />
                  <span>Editar</span>
                </button>
                <button
                  onClick={() => handleDelete(elab)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl cursor-pointer"
                  aria-label="Eliminar práctica"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Elaboraciones Table */}
      <div className="hidden md:block bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 text-[11px] font-semibold uppercase tracking-wider">
                <th className="py-3.5 px-4">Fecha</th>
                <th className="py-3.5 px-4">ID</th>
                <th className="py-3.5 px-4">Depósito Origen</th>
                <th className="py-3.5 px-4">Operación Realizada</th>
                <th className="py-3.5 px-4 text-right">Cantidad</th>
                <th className="py-3.5 px-4">Origen / Destino</th>
                <th className="py-3.5 px-4">% Variedades</th>
                <th className="py-3.5 px-4">Añada / Grado</th>
                <th className="py-3.5 px-4 text-center">Tipo de Vino</th>
                <th className="py-3.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-stone-700">
              {filteredElaboraciones.map((elab) => {
                const origenDep = depositos.find((d) => d.id === elab.depositoOrigenId);
                const wineId = resolveElaboracionWineId(elab, depositos);
                return (
                  <tr key={elab.id} className="hover:bg-stone-50/70 transition-colors">
                    {/* Date */}
                    <td className="py-3.5 px-4 font-semibold text-stone-900 whitespace-nowrap tabular-nums">
                      {elab.fecha}
                    </td>

                    {/* ID en bodega */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {wineId ? (
                        <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 font-mono text-xs font-bold">
                          {wineId}
                        </span>
                      ) : (
                        <span className="text-xs text-stone-400">—</span>
                      )}
                    </td>

                    {/* Origen */}
                    <td className="py-3.5 px-4">
                      {elab.mezclaComponentes && elab.mezclaComponentes.length > 0 ? (
                        <div>
                          <div className="font-bold text-indigo-950 flex items-center gap-1.5">
                            <Droplet className="w-4 h-4 text-indigo-600 shrink-0" />
                            <span>
                              {elab.mezclaComponentes.map((c) => c.depositoId).join(' + ')}
                            </span>
                          </div>
                          <span className="text-xs text-indigo-700 font-medium">
                            Ensamblaje ({elab.mezclaComponentes.length} depósitos)
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="font-bold text-stone-900 flex items-center gap-1.5">
                            <Droplet className="w-4 h-4 text-indigo-600" />
                            <span>{elab.depositoOrigenId}</span>
                          </div>
                          <span className="text-xs text-stone-400">
                            {origenDep?.tipoRecipiente || 'Depósito'}
                          </span>
                        </>
                      )}
                    </td>

                    {/* Operacion (solo nombre general en rojo y dosis/procedencia donde proceda) */}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-rose-900 flex items-center gap-1.5">
                        <span>{elab.operacionRealizada}</span>
                      </div>
                      {elab.operacionRealizada === 'Sulfitado' && elab.cantidadSulfitado && (
                        <div className="text-xs font-semibold text-amber-800 mt-0.5">
                          Dosis: {elab.cantidadSulfitado}
                          {elab.sulfitadoConcentracion ? ` · Conc.: ${elab.sulfitadoConcentracion}` : ''}
                        </div>
                      )}
                      {elab.operacionRealizada === 'Correcciones' && elab.detalleCorreccion && (
                        <div className="text-xs font-semibold text-indigo-800 mt-0.5">
                          Dosis: {elab.detalleCorreccion}
                        </div>
                      )}
                      {elab.mezclaComponentes && elab.mezclaComponentes.length > 0 && (
                        <div className="text-[11px] font-semibold text-indigo-900 mt-0.5 max-w-[260px]">
                          Mezcla:{' '}
                          {elab.mezclaComponentes
                            .map((c) => `${c.depositoId} (${c.litros.toLocaleString('es-ES')} L)`)
                            .join(' + ')}
                        </div>
                      )}
                      {(Number(elab.mermaLitros) || 0) > 0 && (
                        <div className="inline-block mt-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">
                          Merma: -{Number(elab.mermaLitros).toLocaleString('es-ES')} L
                        </div>
                      )}
                      {elab.observaciones &&
                        elab.operacionRealizada !== 'Sulfitado' &&
                        elab.operacionRealizada !== 'Correcciones' && (
                          <div className="text-[11px] text-stone-500 mt-0.5 max-w-[260px]">
                            {elab.observaciones}
                          </div>
                        )}
                    </td>

                    {/* Cantidad (L o kg pasta) */}
                    <td className="py-3.5 px-4 text-right font-bold text-stone-900 whitespace-nowrap tabular-nums">
                      {elab.cantidadLitros.toLocaleString('es-ES')}{' '}
                      <span className="text-xs font-normal text-stone-500">
                        {isPastaKgElab(elab) ? 'kg pasta' : 'L'}
                      </span>
                    </td>

                    {/* Origen / Destino */}
                    <td className="py-3.5 px-4">
                      {elab.operacionRealizada === 'Entrada mosto (Prensa)' ? (
                        <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200 whitespace-nowrap">
                          Prensa → Dep. {elab.depositoOrigenId}
                        </span>
                      ) : elab.operacionRealizada === 'Encubado pasta (Despalillado)' ? (
                        <span className="text-xs px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 font-semibold border border-rose-200 whitespace-nowrap">
                          Despalillado → Dep. {elab.depositoOrigenId}
                        </span>
                      ) : elab.destinoTipo === 'mismo_deposito' ? (
                        <span className="text-xs px-2.5 py-1 rounded-lg bg-stone-100 text-stone-700 font-medium border border-stone-200">
                          Mismo depósito
                        </span>
                      ) : elab.destinoTipo === 'deposito' ? (
                        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-semibold border border-indigo-200">
                          <ArrowRight className="w-3 h-3" /> {elab.depositoDestinoId}
                        </span>
                      ) : elab.destinoTipo === 'embotellado' ? (
                        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                          Salida a Embotellado
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-md bg-stone-100 text-stone-500">
                          Merma / Limpieza
                        </span>
                      )}
                    </td>

                    {/* Variedades */}
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1 max-w-[180px]">
                        {elab.porcentajesVariedades.map((v, i) => (
                          <span
                            key={i}
                            className="text-[11px] px-1.5 py-0.5 bg-stone-100 rounded text-stone-700"
                          >
                            {v.variedad} {v.porcentaje}%
                          </span>
                        ))}
                      </div>
                    </td>

                    {/* Añada y Grado */}
                    <td className="py-3.5 px-4 tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-stone-900 text-xs">
                        {elab.anada || origenDep?.anoCosecha || elab.fecha.slice(0, 4)}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        {elab.gradoAlcoholico !== undefined ? `${elab.gradoAlcoholico}% vol` : '—'}
                      </div>
                    </td>

                    {/* Tipo de Vino */}
                    <td className="py-3.5 px-4 text-center">
                      {(() => {
                        const tv = elab.tipoVino || inferTipoVinoFromVarieties(elab.porcentajesVariedades);
                        return (
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${TIPO_VINO_THEME[tv].badge}`}
                          >
                            {tv}
                          </span>
                        );
                      })()}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => handleOpenEditModal(elab)}
                          className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                          title="Modificar práctica"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(elab)}
                          className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar práctica"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Elaboración Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-xl w-full shadow-2xl border border-stone-200 overflow-hidden max-h-[92vh] flex flex-col pb-safe">
            <div className="p-4 sm:p-5 bg-stone-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-amber-400" />
                <h3 className="font-semibold text-base font-serif-wine">
                  {editingElaboracion ? `Modificar Práctica: ${editingElaboracion.id}` : 'Registrar Operación de Elaboración'}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-stone-300 hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto text-sm text-stone-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="elab-fecha" className="block font-medium text-stone-700 mb-1">Fecha de la Práctica *</label>
                  <input
                    id="elab-fecha"
                    type="date"
                    required
                    value={formData.fecha}
                    onChange={(e) => handleFechaChange(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                  />
                </div>
                {formData.operacionRealizada === 'Ensamblaje / Coupage' ? (
                  <div className="flex flex-col justify-end">
                    <div className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 font-medium">
                      En <strong>Ensamblaje / Coupage</strong> prevalecen los depósitos indicados en la mezcla inferior.
                    </div>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="elab-dep-origen" className="block font-medium text-stone-700 mb-1">Depósito Origen Nº *</label>
                    <select
                      id="elab-dep-origen"
                      required
                      value={formData.depositoOrigenId}
                      onChange={(e) => handleOrigenChange(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white font-medium"
                    >
                      {sortedDepositos.map((d) => {
                        const litrosEnFecha = getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate);
                        return (
                          <option key={d.id} value={d.id}>
                            {d.codigo} - {d.nombre} ({d.capacidadLitros.toLocaleString('es-ES')} L) [{formatLitersEs(litrosEnFecha)} L]
                          </option>
                        );
                      })}
                    </select>
                    {(() => {
                      const snap = formSnapshotsAtDate.get(formData.depositoOrigenId);
                      if (!snap || snap.litros <= 0) {
                        return (
                          <p className="mt-1 text-[11px] text-amber-700 font-medium">
                            Depósito vacío (0 L) en la fecha {formData.fecha}.
                          </p>
                        );
                      }
                      const varTxt =
                        snap.variedades.length > 0
                          ? snap.variedades.map((v) => `${v.variedad} ${v.porcentaje}%`).join(', ')
                          : 'Sin variedades registradas';
                      return (
                        <p className="mt-1 text-[11px] text-stone-600 font-medium">
                          En fecha: <strong className="text-stone-800">{varTxt}</strong>
                          {snap.tipoVino ? ` · ${snap.tipoVino}` : ''}
                          {snap.identificacionVino ? ` · ID ${snap.identificacionVino}` : ''}
                        </p>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Operación Realizada */}
              <div>
                <label htmlFor="elab-operacion" className="block font-medium text-stone-700 mb-1">Operación Realizada *</label>
                <select
                  id="elab-operacion"
                  required
                  value={formData.operacionRealizada}
                  onChange={(e) => {
                    const nextOp = e.target.value as OperacionElaboracion;
                    const wasMix = formData.operacionRealizada === 'Ensamblaje / Coupage';

                    if (nextOp === 'Ensamblaje / Coupage') {
                      const origMeta = getTankCurrentMetadata(
                        formData.depositoOrigenId,
                        formData.fecha,
                        editingElaboracion?.id,
                        formSnapshotsAtDate
                      );
                      const partnerId = getSuggestedBlendPartnerId(
                        formData.depositoOrigenId,
                        origMeta.hasRealVarieties ? origMeta.tipoVino : undefined,
                        formSnapshotsAtDate
                      );
                      // Initialize partner with 0 L so switching to Ensamblaje never silently mixes another color
                      const initialMix: MezclaComponenteItem[] =
                        mezclaComponentes.length >= 2
                          ? mezclaComponentes
                          : [
                              { depositoId: formData.depositoOrigenId, litros: origMeta.litros },
                              ...(partnerId ? [{ depositoId: partnerId, litros: 0 }] : []),
                            ];
                      setMezclaComponentes(initialMix);
                      const validInit = initialMix.filter((c) => Boolean(c.depositoId) && Number(c.litros) > 0);
                      const primaryComp =
                        validInit.length > 0
                          ? [...validInit].sort((a, b) => Number(b.litros) - Number(a.litros))[0]
                          : initialMix[0];
                      const primaryMeta = primaryComp?.depositoId
                        ? getTankCurrentMetadata(
                            primaryComp.depositoId,
                            formData.fecha,
                            editingElaboracion?.id,
                            formSnapshotsAtDate
                          )
                        : null;
                      const totalMix = initialMix.reduce((s, c) => s + (Number(c.litros) || 0), 0);
                      const blended = computeBlendVarietiesAndTipo(
                        initialMix,
                        primaryMeta?.porcentajesVariedades || formData.porcentajesVariedades,
                        primaryMeta?.tipoVino || formData.tipoVino,
                        formSnapshotsAtDate
                      );
                      setFormData({
                        ...formData,
                        operacionRealizada: nextOp,
                        depositoOrigenId: primaryComp?.depositoId || formData.depositoOrigenId,
                        cantidadLitros: totalMix,
                        porcentajesVariedades: blended.porcentajesVariedades,
                        tipoVino: blended.tipoVino,
                        ...(primaryMeta
                          ? {
                              anada: primaryMeta.anada,
                              gradoAlcoholico: primaryMeta.gradoAlcoholico,
                              identificacionVino:
                                formData.identificacionVino || primaryMeta.identificacionVino,
                            }
                          : {}),
                      });
                      if (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length === 1) {
                        setMultiDestinos([{ ...multiDestinos[0], cantidadLitros: totalMix }]);
                      }
                      return;
                    }

                    // Leaving Ensamblaje / Coupage: always restore real varieties, wine type, and liters from origin tank
                    if (wasMix) {
                      const restoredMeta = getTankCurrentMetadata(
                        formData.depositoOrigenId,
                        formData.fecha,
                        editingElaboracion?.id,
                        formSnapshotsAtDate
                      );
                      setFormData({
                        ...formData,
                        operacionRealizada: nextOp,
                        cantidadLitros: restoredMeta.litros,
                        porcentajesVariedades: restoredMeta.porcentajesVariedades,
                        tipoVino: restoredMeta.tipoVino,
                        anada: restoredMeta.anada,
                        gradoAlcoholico: restoredMeta.gradoAlcoholico,
                        identificacionVino: restoredMeta.identificacionVino,
                        bagazoKg:
                          nextOp === 'Descube/Prensado'
                            ? estimateBagazoDescubeKg(
                                formData.depositoOrigenId,
                                restoredMeta.litros,
                                entradasUva,
                                elaboraciones
                              )
                            : formData.bagazoKg,
                      });
                      if (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length === 1) {
                        setMultiDestinos([
                          {
                            ...multiDestinos[0],
                            depositoDestinoId:
                              multiDestinos[0].depositoDestinoId !== formData.depositoOrigenId
                                ? multiDestinos[0].depositoDestinoId
                                : getFirstOtherTankId(formData.depositoOrigenId, [], formSnapshotsAtDate),
                            cantidadLitros: restoredMeta.litros,
                            identificacionVino: restoredMeta.identificacionVino,
                          },
                        ]);
                      }
                      return;
                    }

                    setFormData({
                      ...formData,
                      operacionRealizada: nextOp,
                      bagazoKg:
                        nextOp === 'Descube/Prensado'
                          ? estimateBagazoDescubeKg(
                              formData.depositoOrigenId,
                              formData.cantidadLitros,
                              entradasUva,
                              elaboraciones
                            )
                          : formData.bagazoKg,
                    });
                  }}
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white font-medium text-rose-900"
                >
                  {(OPERACIONES_ENOLOGICAS.includes(formData.operacionRealizada)
                    ? OPERACIONES_ENOLOGICAS
                    : [formData.operacionRealizada, ...OPERACIONES_ENOLOGICAS]
                  ).map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>

              {/* Casilla de Mermas debajo de Operación Realizada */}
              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/70 space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    id="elab-merma-check"
                    type="checkbox"
                    checked={formData.tieneMerma}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData((prev) => ({
                        ...prev,
                        tieneMerma: checked,
                        mermaLitros: checked ? (prev.mermaLitros > 0 ? prev.mermaLitros : 0) : 0,
                      }));
                    }}
                    className="w-4 h-4 rounded border-stone-300 text-rose-900 focus:ring-rose-800 cursor-pointer"
                  />
                  <span className="font-semibold text-stone-800 text-sm">Mermas</span>
                  <span className="text-xs text-stone-500">
                    {formData.operacionRealizada === 'Ensamblaje / Coupage'
                      ? `(descuenta los litros perdidos del primer depósito de la mezcla: ${
                          mezclaComponentes.find((c) => c.depositoId && Number(c.litros) > 0)?.depositoId ||
                          formData.depositoOrigenId
                        } y los registra en trazabilidad y libros)`
                      : '(descuenta los litros perdidos del depósito de origen y los registra en trazabilidad y libros)'}
                  </span>
                </label>
                {formData.tieneMerma && (
                  <div>
                    <label htmlFor="elab-merma-litros" className="block font-medium text-rose-950 text-xs mb-1">
                      Litros perdidos por merma *
                    </label>
                    <div className="relative">
                      <input
                        id="elab-merma-litros"
                        type="number"
                        required
                        step="any"
                        min={0.1}
                        placeholder="Ej. 15"
                        value={formData.mermaLitros || ''}
                        onChange={(e) => setFormData({ ...formData, mermaLitros: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-rose-300 rounded-xl bg-white text-stone-900 text-sm font-bold pr-10 tabular-nums"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400 font-medium">L</span>
                    </div>
                  </div>
                )}
              </div>

              {/* If Ensamblaje / Coupage is selected: participating tanks & liters */}
              {formData.operacionRealizada === 'Ensamblaje / Coupage' && (
                <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-indigo-950 text-xs uppercase tracking-wider">
                        Depósitos que intervienen en la mezcla
                      </h4>
                      <p className="text-[11px] text-indigo-800">
                        Indica cada depósito participante y los litros que aporta al ensamblaje.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddMixRow}
                      className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-indigo-900 text-white hover:bg-indigo-800 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Añadir depósito</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {mezclaComponentes.map((comp, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-indigo-100"
                      >
                        <div className="sm:col-span-7">
                          <label className="block text-[10px] font-semibold text-stone-500 mb-0.5">
                            Depósito en la mezcla *
                          </label>
                          <select
                            required
                            value={comp.depositoId}
                            onChange={(e) => {
                              const newDepId = e.target.value;
                              const depObj = depositos.find((d) => d.id === newDepId);
                              const dateLiters = depObj
                                ? getTankLitersAtDate(depObj, formData.fecha, formSnapshotsAtDate)
                                : 0;
                              const nextMix = mezclaComponentes.map((r, i) =>
                                i === idx
                                  ? {
                                      depositoId: newDepId,
                                      litros: dateLiters,
                                    }
                                  : r
                              );
                              syncMixUpdates(nextMix, true);
                            }}
                            className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg bg-white font-medium"
                          >
                            {sortedDepositos.map((d) => {
                              const litrosEnFecha = getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate);
                              return (
                                <option key={d.id} value={d.id}>
                                  {d.codigo} - {d.nombre} ({d.capacidadLitros.toLocaleString('es-ES')} L) [{formatLitersEs(litrosEnFecha)} L]
                                </option>
                              );
                            })}
                          </select>
                          {(() => {
                            const snap = formSnapshotsAtDate.get(comp.depositoId);
                            if (!snap || snap.litros <= 0) {
                              return (
                                <p className="mt-0.5 text-[10px] text-amber-700">
                                  Vacío en esta fecha (0 L)
                                </p>
                              );
                            }
                            const txt =
                              snap.variedades.length > 0
                                ? snap.variedades.map((v) => `${v.variedad} ${v.porcentaje}%`).join(', ')
                                : 'Sin variedades';
                            return (
                              <p className="mt-0.5 text-[10px] text-stone-500">
                                {txt}
                                {snap.tipoVino ? ` · ${snap.tipoVino}` : ''}
                              </p>
                            );
                          })()}
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-[10px] font-semibold text-stone-500 mb-0.5">
                            Litros a mezclar *
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              required
                              min={0.1}
                              step="any"
                              value={comp.litros || ''}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const nextMix = mezclaComponentes.map((r, i) =>
                                  i === idx ? { ...r, litros: val } : r
                                );
                                syncMixUpdates(nextMix);
                              }}
                              className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg font-bold tabular-nums text-right pr-6"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-stone-400">L</span>
                          </div>
                        </div>

                        <div className="sm:col-span-1 flex justify-end sm:pt-4">
                          <button
                            type="button"
                            onClick={() => handleRemoveMixRow(idx)}
                            disabled={mezclaComponentes.length <= 1}
                            className="p-1.5 text-stone-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                            title="Quitar depósito de la mezcla"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {volumeValidation.hasBlancoTintoMix && (
                    <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-950 font-medium">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Aviso: esta mezcla combina depósitos de vino <strong>Blanco</strong> y <strong>Tinto</strong>. Confirma que el coupage es intencionado.
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-indigo-200 tabular-nums">
                    <span className="text-indigo-950 font-semibold">
                      Total de la mezcla:{' '}
                      <strong>
                        {formatLitersEs(
                          mezclaComponentes.reduce((sum, r) => sum + (Number(r.litros) || 0), 0)
                        )}{' '}
                        L
                      </strong>
                    </span>
                    <span className="text-[11px] text-indigo-800">
                      {formData.porcentajesVariedades.map((v) => `${v.variedad} ${v.porcentaje}%`).join(', ')}
                    </span>
                  </div>
                </div>
              )}

              {/* Tipo de Vino, Añada y Grado Alcohólico */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="elab-tipo-vino" className="block font-medium text-stone-700 mb-1">Tipo de Vino *</label>
                  <select
                    id="elab-tipo-vino"
                    required
                    value={formData.tipoVino}
                    onChange={(e) => setFormData({ ...formData, tipoVino: e.target.value as TipoVino })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white font-semibold text-stone-800"
                  >
                    {TIPOS_VINO.map((tv) => (
                      <option key={tv} value={tv}>
                        {tv}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="elab-anada" className="block font-medium text-stone-700 mb-1">Añada *</label>
                  <input
                    id="elab-anada"
                    type="number"
                    required
                    min={1990}
                    max={2100}
                    value={formData.anada || ''}
                    onChange={(e) => setFormData({ ...formData, anada: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl font-semibold tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="elab-grado" className="block font-medium text-stone-700 mb-1">Grado Alcohólico *</label>
                  <div className="relative">
                    <input
                      id="elab-grado"
                      type="number"
                      required
                      step="0.1"
                      min={0}
                      max={25}
                      value={formData.gradoAlcoholico ?? ''}
                      onChange={(e) => setFormData({ ...formData, gradoAlcoholico: Number(e.target.value) })}
                      placeholder="12.5"
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl pr-12 font-semibold tabular-nums"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400 font-medium">% vol</span>
                  </div>
                </div>
              </div>

              {/* If Sulfitado is selected: ml/L + concentración */}
              {formData.operacionRealizada === 'Sulfitado' && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="elab-sulfitado" className="block font-medium text-amber-950 text-xs mb-1">
                        Cantidad Añadida (ml por litro) *
                      </label>
                      <div className="relative">
                        <input
                          id="elab-sulfitado"
                          type="number"
                          required
                          step="any"
                          min={0.001}
                          placeholder="Ej. 0.4"
                          value={formData.sulfitadoMlL}
                          onChange={(e) => setFormData({ ...formData, sulfitadoMlL: e.target.value })}
                          className="w-full px-3 py-2 border border-amber-300 rounded-xl bg-white text-stone-900 text-sm font-semibold pr-12 tabular-nums"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-500 font-semibold">ml/L</span>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="elab-sulfitado-conc" className="block font-medium text-amber-950 text-xs mb-1">
                        Concentración del sulfuroso *
                      </label>
                      <input
                        id="elab-sulfitado-conc"
                        type="text"
                        required
                        list="sulfitado-conc-options"
                        placeholder="Ej. 15% o 180 g/L"
                        value={formData.sulfitadoConcentracion}
                        onChange={(e) =>
                          setFormData({ ...formData, sulfitadoConcentracion: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-amber-300 rounded-xl bg-white text-stone-900 text-sm font-semibold"
                      />
                      <datalist id="sulfitado-conc-options">
                        <option value="5%" />
                        <option value="10%" />
                        <option value="15%" />
                        <option value="18%" />
                        <option value="150 g/L" />
                        <option value="180 g/L" />
                      </datalist>
                    </div>
                  </div>
                  {editingElaboracion &&
                    formData.cantidadSulfitado &&
                    !parseSulfitadoMlL(formData.cantidadSulfitado) && (
                      <p className="text-[11px] text-amber-900">
                        Registro anterior: <strong>{formData.cantidadSulfitado}</strong>
                      </p>
                    )}
                  {Number(formData.sulfitadoMlL.replace(',', '.')) > 0 && formData.cantidadLitros > 0 && (
                    <p className="text-[11px] text-amber-900 font-medium tabular-nums">
                      Total sulfuroso añadido:{' '}
                      <strong>
                        {(
                          Number(formData.sulfitadoMlL.replace(',', '.')) * formData.cantidadLitros
                        ).toLocaleString('es-ES', { maximumFractionDigits: 1 })}{' '}
                        ml
                      </strong>{' '}
                      (
                      {(
                        (Number(formData.sulfitadoMlL.replace(',', '.')) * formData.cantidadLitros) /
                        1000
                      ).toFixed(3)}{' '}
                      L) en {formData.cantidadLitros.toLocaleString('es-ES')} L
                    </p>
                  )}
                </div>
              )}

              {/* Legacy Correcciones display if editing historical record */}
              {formData.operacionRealizada === 'Correcciones' && (
                <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl">
                  <label htmlFor="elab-correccion" className="block font-medium text-indigo-950 text-xs mb-1">
                    Detalle de la Corrección Realizada *
                  </label>
                  <input
                    id="elab-correccion"
                    type="text"
                    required
                    placeholder="Ej. Corrección ácida con ácido tartárico 1.5 g/L, nutrientes de fermentación..."
                    value={formData.detalleCorreccion}
                    onChange={(e) => setFormData({ ...formData, detalleCorreccion: e.target.value })}
                    className="w-full px-3 py-2 border border-indigo-300 rounded-xl bg-white text-stone-900 text-sm font-semibold"
                  />
                </div>
              )}

              {/* If Descube/Prensado is selected: APPCC Bagazo output */}
              {formData.operacionRealizada === 'Descube/Prensado' && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    formData.tipoVino === 'Tinto'
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-amber-50 border-amber-200'
                  }`}
                >
                  {formData.tipoVino === 'Tinto' ? (
                    <>
                      <div className="text-xs font-semibold text-emerald-950">
                        Descube/Prensado de vino tinto: generará asiento automático de{' '}
                        <strong>Bagazo de prensado</strong> y limpieza de <strong>Prensa</strong> en APPCC.
                      </div>
                      <div>
                        <label htmlFor="elab-bagazo-kg" className="block font-medium text-emerald-950 text-xs mb-1">
                          Bagazo de prensado generado (kg, para APPCC) *
                        </label>
                        <div className="relative">
                          <input
                            id="elab-bagazo-kg"
                            type="number"
                            required
                            min={1}
                            value={formData.bagazoKg || ''}
                            onChange={(e) => setFormData({ ...formData, bagazoKg: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-emerald-300 rounded-xl bg-white text-stone-900 text-sm font-semibold pr-10 tabular-nums"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400">kg</span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-xs font-medium text-amber-950">
                      El Descube/Prensado aplica únicamente a vinos <strong>Tintos</strong>. Cambia el Tipo de Vino a{' '}
                      <strong>Tinto</strong> para registrar la salida de subproducto bagazo en APPCC.
                    </div>
                  )}
                </div>
              )}

              {/* Identificación en bodega (ID) */}
              {(editingElaboracion || formData.destinoTipo !== 'deposito') && (
                <div>
                  <label htmlFor="elab-identificacion-vino" className="block font-medium text-stone-700 mb-1">
                    ID (Identificación del vino en bodega)
                  </label>
                  <input
                    id="elab-identificacion-vino"
                    type="text"
                    placeholder="Ej. XOU-25-DEP1, Fontán Lote A, Brancellao B1..."
                    value={formData.identificacionVino}
                    onChange={(e) => setFormData({ ...formData, identificacionVino: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono font-semibold text-stone-900"
                  />
                </div>
              )}

              {/* Cantidad Litros and Destino */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="elab-litros" className="block font-medium text-stone-700 mb-1">
                    {formData.operacionRealizada === 'Encubado pasta (Despalillado)'
                      ? 'Cantidad de Pasta (kg) *'
                      : 'Cantidad en Litros Intervenidos *'}
                  </label>
                  <div className="relative">
                    <input
                      id="elab-litros"
                      type="number"
                      required
                      readOnly={
                        formData.operacionRealizada === 'Ensamblaje / Coupage' ||
                        (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length > 1)
                      }
                      value={formData.cantidadLitros}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setFormData({
                          ...formData,
                          cantidadLitros: val,
                          bagazoKg:
                            formData.operacionRealizada === 'Descube/Prensado'
                              ? estimateBagazoDescubeKg(
                                  formData.depositoOrigenId,
                                  val,
                                  entradasUva,
                                  elaboraciones
                                )
                              : formData.bagazoKg,
                        });
                        if (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length === 1) {
                          setMultiDestinos([
                            {
                              ...multiDestinos[0],
                              cantidadLitros: val,
                            },
                          ]);
                        }
                      }}
                      className={`w-full px-3 py-2 border border-stone-300 rounded-xl pr-8 font-semibold ${
                        formData.operacionRealizada === 'Ensamblaje / Coupage' ||
                        (!editingElaboracion && formData.destinoTipo === 'deposito' && multiDestinos.length > 1)
                          ? 'bg-stone-100 text-stone-700'
                          : ''
                      }`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400">
                      {formData.operacionRealizada === 'Encubado pasta (Despalillado)' ? 'kg' : 'L'}
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="elab-destino-tipo" className="block font-medium text-stone-700 mb-1">Tipo de Destino *</label>
                  <select
                    id="elab-destino-tipo"
                    value={formData.destinoTipo}
                    onChange={(e) => {
                      const nextTipo = e.target.value as ElaboracionRegistro['destinoTipo'];
                      const nextDestId =
                        formData.depositoDestinoId && formData.depositoDestinoId !== formData.depositoOrigenId
                          ? formData.depositoDestinoId
                          : getFirstOtherTankId(formData.depositoOrigenId);
                      setFormData({
                        ...formData,
                        destinoTipo: nextTipo,
                        depositoDestinoId: nextTipo === 'deposito' ? nextDestId : formData.depositoOrigenId,
                      });
                      if (!editingElaboracion && nextTipo === 'deposito' && multiDestinos.length === 0) {
                        setMultiDestinos([
                          {
                            depositoDestinoId: nextDestId,
                            cantidadLitros: formData.cantidadLitros,
                            identificacionVino: formData.identificacionVino || '',
                          },
                        ]);
                      }
                    }}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                  >
                    {editingElaboracion?.destinoTipo === 'merma_limpieza' && (
                      <option value="merma_limpieza">Merma / Desborre (anterior)</option>
                    )}
                    <option value="mismo_deposito">Mismo Depósito (Tratamiento en tanque)</option>
                    <option value="deposito">Otro Depósito (Trasiego)</option>
                    <option value="embotellado">Salida a Embotellado</option>
                  </select>
                </div>
              </div>

              {formData.destinoTipo === 'deposito' && editingElaboracion && (
                <div>
                  <label htmlFor="elab-dep-destino" className="block font-medium text-stone-700 mb-1">Depósito Destino del Trasiego *</label>
                  <select
                    id="elab-dep-destino"
                    required
                    value={formData.depositoDestinoId || ''}
                    onChange={(e) => setFormData({ ...formData, depositoDestinoId: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                  >
                    {sortedDepositos
                      .filter(
                        (d) =>
                          formData.operacionRealizada === 'Ensamblaje / Coupage' ||
                          d.id !== formData.depositoOrigenId
                      )
                      .map((d) => {
                        const litrosEnFecha = getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate);
                        return (
                          <option key={d.id} value={d.id}>
                            {d.codigo} - {d.nombre} (Capacidad: {d.capacidadLitros.toLocaleString('es-ES')}L - Ocupado: {formatLitersEs(litrosEnFecha)}L)
                          </option>
                        );
                      })}
                  </select>
                </div>
              )}

              {formData.destinoTipo === 'deposito' && !editingElaboracion && (
                <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-indigo-950 text-xs uppercase tracking-wider">
                        Depósitos Destino del Trasiego (reparto e ID)
                      </h4>
                      <p className="text-[11px] text-indigo-800">
                        {formData.operacionRealizada === 'Ensamblaje / Coupage'
                          ? `Añade uno o varios depósitos destino para recibir la mezcla (${
                              mezclaComponentes
                                .filter((c) => c.depositoId && Number(c.litros) > 0)
                                .map((c) => c.depositoId)
                                .join(' + ') || 'mezcla'
                            }).`
                          : `Añade uno o varios depósitos destino para repartir el volumen del depósito ${formData.depositoOrigenId}.`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {multiDestinos.length > 1 && (
                        <button
                          type="button"
                          onClick={handleSplitDestinosEqually}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-white text-indigo-900 border border-indigo-300 hover:bg-indigo-100 rounded-lg cursor-pointer"
                        >
                          Reparto equitativo
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleAddDestinoRow}
                        className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-indigo-900 text-white hover:bg-indigo-800 rounded-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Añadir depósito</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {multiDestinos.map((dest, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-indigo-100"
                      >
                        <div className="sm:col-span-5">
                          <label className="block text-[10px] font-semibold text-stone-500 mb-0.5">
                            Depósito Destino *
                          </label>
                          <select
                            required
                            value={dest.depositoDestinoId}
                            onChange={(e) => {
                              const nextRows = multiDestinos.map((r, i) =>
                                i === idx ? { ...r, depositoDestinoId: e.target.value } : r
                              );
                              setMultiDestinos(nextRows);
                            }}
                            className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg bg-white font-medium"
                          >
                            {sortedDepositos
                              .filter(
                                (d) =>
                                  formData.operacionRealizada === 'Ensamblaje / Coupage' ||
                                  d.id !== formData.depositoOrigenId
                              )
                              .map((d) => {
                                const ocupEnFecha = getTankLitersAtDate(d, formData.fecha, formSnapshotsAtDate);
                                const libre = Math.max(0, (Number(d.capacidadLitros) || 0) - ocupEnFecha);
                                return (
                                  <option key={d.id} value={d.id}>
                                    {d.codigo} - {d.nombre} (Libre: {formatLitersEs(libre)}L)
                                  </option>
                                );
                              })}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-semibold text-stone-500 mb-0.5">
                            Litros *
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            value={dest.cantidadLitros || ''}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              const nextRows = multiDestinos.map((r, i) =>
                                i === idx ? { ...r, cantidadLitros: val } : r
                              );
                              setMultiDestinos(nextRows);
                              const nextSum = nextRows.reduce(
                                (sum, r) => sum + (Number(r.cantidadLitros) || 0),
                                0
                              );
                              setFormData((prev) => ({ ...prev, cantidadLitros: nextSum }));
                            }}
                            className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg font-bold tabular-nums text-right"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-semibold text-stone-500 mb-0.5">
                            ID Destino
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. XOU-25-B1"
                            value={dest.identificacionVino}
                            onChange={(e) => {
                              const nextRows = multiDestinos.map((r, i) =>
                                i === idx ? { ...r, identificacionVino: e.target.value } : r
                              );
                              setMultiDestinos(nextRows);
                            }}
                            className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg font-mono font-semibold"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end sm:pt-4">
                          <button
                            type="button"
                            onClick={() => handleRemoveDestinoRow(idx)}
                            disabled={multiDestinos.length <= 1}
                            className="p-1.5 text-stone-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                            title="Quitar depósito destino"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {(() => {
                    const isMixOp = formData.operacionRealizada === 'Ensamblaje / Coupage';
                    const totalDistrib = multiDestinos.reduce(
                      (sum, r) => sum + (Number(r.cantidadLitros) || 0),
                      0
                    );
                    const disp = isMixOp
                      ? mezclaComponentes
                          .filter((c) => Boolean(c.depositoId) && Number(c.litros) > 0)
                          .reduce((sum, c) => sum + Number(c.litros), 0)
                      : cleanTankLiters(formSnapshotsAtDate.get(formData.depositoOrigenId)?.litros || 0);
                    const over = totalDistrib > disp + 0.01;
                    const unused = !over && disp > 0.01 && disp - totalDistrib > 0.01 ? disp - totalDistrib : 0;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-indigo-200 tabular-nums">
                        <span className="text-indigo-950 font-semibold">
                          Total a trasegar: <strong>{formatLitersEs(totalDistrib)} L</strong>
                        </span>
                        <span
                          className={
                            over
                              ? 'text-rose-700 font-bold'
                              : unused > 0
                              ? 'text-amber-700 font-semibold'
                              : 'text-indigo-800'
                          }
                        >
                          {isMixOp
                            ? `Total mezcla: ${formatLitersEs(disp)} L`
                            : `Disponible en ${formData.depositoOrigenId}: ${formatLitersEs(disp)} L`}
                          {over
                            ? ` (supera en ${formatLitersEs(totalDistrib - disp)} L)`
                            : unused > 0
                            ? ` (sin asignar: ${formatLitersEs(unused)} L)`
                            : ''}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {volumeValidation.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
                  {volumeValidation.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {volumeValidation.blockingErrors.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs space-y-1">
                  {volumeValidation.blockingErrors.map((err, i) => (
                    <div key={i} className="flex items-start gap-2 font-semibold">
                      <Ban className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{err}</span>
                    </div>
                  ))}
                </div>
              )}

              {formError && !volumeValidation.blockingErrors.includes(formError) && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="pt-3 border-t border-stone-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-stone-600 bg-stone-100 hover:bg-stone-200 rounded-xl font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={volumeValidation.blockingErrors.length > 0}
                  className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 bg-rose-900 hover:bg-rose-800 disabled:bg-stone-300 disabled:text-stone-500 disabled:cursor-not-allowed text-white rounded-xl font-medium shadow-sm cursor-pointer transition-colors"
                >
                  {editingElaboracion ? 'Guardar Cambios' : 'Registrar Operación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDeleteModal
        isOpen={deleteConfirm.isOpen}
        title="Eliminar Práctica de Elaboración"
        message={`¿Deseas eliminar el registro "${deleteConfirm.details}"?`}
        canDelete={true}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteConfirm({ ...deleteConfirm, isOpen: false })}
      />
    </div>
  );
};
