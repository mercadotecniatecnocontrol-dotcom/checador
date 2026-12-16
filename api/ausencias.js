'use strict';
/*
 * Ausencias (vacaciones, incapacidad, permisos, falta justificada, día festivo): esos días no cuentan como falta.
 * GET  /api/ausencias?desde=AAAA-MM-DD&hasta=AAAA-MM-DD   -> ausencias que tocan el periodo
 * POST /api/ausencias { usuario_checador|null, tipo, desde, hasta, comentario, por }   -> registrar
 * POST /api/ausencias { cancelar: id, por }                                              -> cancelar
 */
const { manejar, sb, leerPersonas, vistaPersona, esDia, diaLocal, sumarDias, TIPOS_AUSENCIA } = require('./_lib');

module.exports = manejar(async (req, res) => {
  if (req.method === 'POST') {
    const b = req.body || {};
    const por = String(b.por || '').trim().slice(0, 80);
    if (!por) return res.status(400).json({ error: 'Escribe tu nombre para registrar quién lo hizo.' });

    if (b.cancelar != null) {
      const { error } = await sb().from('checador_ausencias')
        .update({ cancelada: true, cancelada_por: por, cancelada_en: new Date().toISOString() }).eq('id', b.cancelar);
      if (error) throw error;
      return res.json({ ok: true });
    }

    const tipo = String(b.tipo || '');
    if (!TIPOS_AUSENCIA[tipo]) return res.status(400).json({ error: 'Elige el tipo de ausencia.' });
    if (!esDia(b.desde) || !esDia(b.hasta)) return res.status(400).json({ error: 'Elige las fechas.' });
    if (b.hasta < b.desde) return res.status(400).json({ error: 'La fecha final no puede ser antes de la inicial.' });
    const usuario = String(b.usuario_checador || '').trim() || null;
    if (!usuario && tipo !== 'DIA_FESTIVO') return res.status(400).json({ error: 'Elige a la persona. «Todos» solo se usa para día festivo.' });
    const dias = Math.round((Date.parse(b.hasta) - Date.parse(b.desde)) / 86400000) + 1;
    if (dias > 366) return res.status(400).json({ error: 'El periodo no puede ser mayor a un año.' });
    const { data, error } = await sb().from('checador_ausencias').insert({
      usuario_checador: usuario, tipo, desde: b.desde, hasta: b.hasta,
      comentario: String(b.comentario || '').trim().slice(0, 500) || null, registrado_por: por,
    }).select();
    if (error) throw error;
    return res.json(data[0]);
  }

  // Por omisión: desde hace 2 meses en adelante (incluye vacaciones ya programadas)
  const hoy = diaLocal(new Date());
  const desde = esDia(req.query.desde) ? req.query.desde : sumarDias(hoy, -60);
  const hasta = esDia(req.query.hasta) ? req.query.hasta : '9999-12-31';
  const { data, error } = await sb().from('checador_ausencias').select('*')
    .eq('cancelada', false).lte('desde', hasta).gte('hasta', desde)
    .order('desde', { ascending: false }).range(0, 999);
  if (error) throw error;
  const personas = await leerPersonas();
  res.json(data.map((a) => ({
    ...a,
    tipoTexto: TIPOS_AUSENCIA[a.tipo] || a.tipo,
    persona: a.usuario_checador ? vistaPersona(personas.get(a.usuario_checador), a.usuario_checador) : null,
  })));
});
