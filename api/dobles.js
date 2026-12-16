'use strict';
/*
 * Checadas dobles: la misma persona checó otra vez dentro de 10 minutos.
 * GET  /api/dobles?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&usuario=ID  -> grupos de checadas dobles
 * POST /api/dobles  { por: "Nombre de quien elimina", eliminar: [{ id, comentario }] }
 *   No se borran: quedan marcadas como eliminadas (con comentario, quién y cuándo) y dejan de contar
 *   en la página, el saldo, la comida y los reportes de Excel.
 */
const { manejar, sb, leerRango, leerPersonas, vistaPersona, diaLocal, horaLocal, inicioDelDia, sumarDias } = require('./_lib');

const VENTANA_MIN = 10;

module.exports = manejar(async (req, res) => {
  if (req.method === 'POST') {
    const b = req.body || {};
    const por = String(b.por || '').trim().slice(0, 80);
    if (!por) return res.status(400).json({ error: 'Escribe tu nombre para registrar quién elimina.' });
    const lista = Array.isArray(b.eliminar) ? b.eliminar : [];
    if (!lista.length) return res.status(400).json({ error: 'No hay checadas para eliminar.' });
    for (const x of lista) {
      if (x == null || x.id == null || x.id === '') return res.status(400).json({ error: 'Falta el número de la checada.' });
      if (String(x.comentario || '').trim().length < 3) return res.status(400).json({ error: 'Cada checada doble necesita un comentario.' });
    }
    const en = new Date().toISOString();
    for (const x of lista) {
      const { error } = await sb().from('checador_registros').update({
        eliminada: true,
        eliminada_comentario: String(x.comentario).trim().slice(0, 500),
        eliminada_por: por,
        eliminada_en: en,
      }).eq('id', x.id).eq('eliminada', false);
      if (error) throw error;
    }
    return res.json({ ok: true, eliminadas: lista.length });
  }

  const { desde, hasta } = leerRango(req.query);
  const usuario = req.query.usuario ? String(req.query.usuario) : null;
  const ini = inicioDelDia(desde).toISOString();
  const fin = inicioDelDia(sumarDias(hasta, 1)).toISOString();
  const regs = [];
  for (let i = 0; ; i += 1000) {
    let q = sb().from('checador_registros').select('id, usuario_checador, fecha_hora')
      .eq('eliminada', false).gte('fecha_hora', ini).lt('fecha_hora', fin);
    if (usuario) q = q.eq('usuario_checador', usuario);
    const { data, error } = await q.order('usuario_checador').order('fecha_hora').order('id').range(i, i + 999);
    if (error) throw error;
    regs.push(...data);
    if (data.length < 1000) break;
  }

  const personas = await leerPersonas();
  const grupos = [];
  let actual = null;
  for (const r of regs) {
    const f = new Date(r.fecha_hora);
    const dia = diaLocal(f);
    const mismo = actual && actual.usuario === r.usuario_checador && actual.dia === dia;
    // Se compara contra la última checada que sí se conserva
    if (mismo && (f - actual.base) / 60000 <= VENTANA_MIN) {
      actual.grupo.dobles.push({ id: r.id, hora: horaLocal(f), minutos: Math.round((f - actual.base) / 60000) });
      continue;
    }
    actual = {
      usuario: r.usuario_checador, dia, base: f,
      grupo: { ...vistaPersona(personas.get(r.usuario_checador), r.usuario_checador), dia, conserva: { id: r.id, hora: horaLocal(f) }, dobles: [] },
    };
    grupos.push(actual.grupo);
  }
  const conDobles = grupos.filter((g) => g.dobles.length)
    .sort((a, b) => (a.dia === b.dia ? a.nombre.localeCompare(b.nombre, 'es') : a.dia < b.dia ? 1 : -1));
  res.json({ desde, hasta, ventana: VENTANA_MIN, total: conDobles.reduce((n, g) => n + g.dobles.length, 0), grupos: conDobles });
});
