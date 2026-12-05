/**
 * Mis Finanzas · planilla de Google
 * - Cada 5 minutos lee los mails de bancos y billeteras y carga los pagos/cobros en "Movimientos".
 * - Todos los días a las 9: registra los vencimientos marcados como "Pagado" (y pasa los mensuales
 *   al mes siguiente) y te manda un mail con lo que vence pronto.
 *
 * Instalación: pegá este código en script.google.com, elegí la función "instalar" y tocá Ejecutar.
 */
const HOJA_ID = 'PEGAR_ID_DE_LA_PLANILLA';
// Tu nombre como figura en los bancos: las transferencias a tus propias cuentas se ignoran
const MI_NOMBRE = 'PEGAR_TU_NOMBRE';

const ETIQUETA = 'mis-finanzas-planilla';
const BUSQUEDA = 'newer_than:45d -label:' + ETIQUETA + ' -category:promotions ' +
  'from:(avisos@bbva.com.ar OR mercadopago OR modo OR naranjax OR arqfinance OR uala OR brubank)';
const ZONA = 'America/Argentina/Buenos_Aires';

// ---------------------------------------------------------------- Mails -> Movimientos
function revisarMails() {
  const hoja = SpreadsheetApp.openById(HOJA_ID).getSheetByName('Movimientos');
  const etiqueta = GmailApp.getUserLabelByName(ETIQUETA) || GmailApp.createLabel(ETIQUETA);
  GmailApp.search(BUSQUEDA, 0, 30).forEach(function (hilo) {
    hilo.getMessages().forEach(function (m) {
      const r = interpretar(m.getSubject(), m.getPlainBody());
      if (!r) return;
      const origen = m.getFrom().replace(/<.*>/, '').replace(/"/g, '').trim() || 'Gmail';
      agregarMovimiento(hoja, soloFecha(m.getDate()), r.tipo, r.quien, r.cat, r.monto, 'Pagado', origen.slice(0, 30));
    });
    hilo.addLabel(etiqueta);
  });
}

function agregarMovimiento(hoja, fecha, tipo, concepto, cat, monto, estado, origen) {
  const fila = hoja.getRange('A:A').getValues().filter(function (v) { return v[0] !== ''; }).length + 1;
  hoja.getRange(fila, 1, 1, 7).setValues([[fecha, tipo, concepto, cat, monto, estado, origen]]);
}

function soloFecha(d) {
  const s = Utilities.formatDate(d, ZONA, 'yyyy-MM-dd').split('-');
  return new Date(+s[0], +s[1] - 1, +s[2]);
}

function sinAcentos(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

function esPropio(nombre, texto) {
  const mios = sinAcentos(MI_NOMBRE + ' ' + ((texto.match(/hola,?\s+([a-zñáéíóú ]{3,60}?)[,:]/i) || [])[1] || ''))
    .split(/\s+/).filter(function (w) { return w.length > 2 && w !== 'pegar' && w !== 'nombre'; });
  const suyos = sinAcentos(nombre).split(/\s+/).filter(function (w) { return w.length > 2; });
  if (!suyos.length) return false;
  const comunes = suyos.filter(function (w) { return mios.indexOf(w) >= 0; }).length;
  return comunes >= Math.min(3, suyos.length);
}

const CATEGORIAS = [
  [/super|mercadito|autoservicio|chino|verdu|carnic|almac|coto|carrefour|jumbo|changomas/, 'Super'],
  [/edenor|edesur|metrogas|aysa|naturgy|internet|movistar|personal|claro|telecentro|fibertel|netflix|spotify|disney|youtube/, 'Servicios'],
  [/alquiler|expensa|ferret|easy|sodimac/, 'Hogar'],
  [/ypf|shell|axion|puma|nafta|sube|uber|cabify|didi|peaje|estacionamiento/, 'Transporte'],
  [/farmac|medic|osde|swiss|galeno|prepaga|obra social|dentist/, 'Salud'],
  [/rappi|pedidos ?ya|mcdonald|burger|cafe|resto|pizza|helad|cine|hoyts|cinemark|steam|playstation|almuerzo|cena/, 'Ocio'],
  [/curso|facultad|colegio|escuela|libreria|udemy/, 'Educación'],
  [/tarjeta|visa|mastercard|amex/, 'Tarjeta crédito'],
  [/prestamo|cuota/, 'Préstamo']
];

function interpretar(asunto, cuerpo) {
  const t = (asunto + '. ' + cuerpo).replace(/\s+/g, ' ');
  const n = sinAcentos(t);
  if (/aviso transferencia inmediata debitada/.test(n)) return null;            // BBVA repite la transferencia
  if (/(sospechos|bloqueamos|lista de espera|promo|descuento|sorteo|rendimiento|resumen de cuenta|beneficio)/.test(n)
      && !/(realizaste|pagaste|transferiste|recibiste|enviaste)/.test(sinAcentos(asunto))) return null;
  const ingreso = /(recibiste|te (transfirieron|enviaron|pagaron|devolvieron|depositaron)|se acredito|acreditamos|ingresaron|cobraste)/.test(n);
  const gasto = /(realizaste (una|un|la siguiente) (transferencia|pago|compra)|has realizado (una|un) (transferencia|pago)|hiciste (una|un) (transferencia|pago)|pagaste|transferiste|enviaste|compraste|compra (aprobada|realizada)|pago (aprobado|realizado|exitoso|confirmado)|transferencia (enviada|realizada)|debitamos|se debito)/.test(n);
  if (!ingreso && !gasto) return null;

  // Monto: "$ 17.600,00", "ARS 17.600,00" o "3,800 ARS"
  let monto = 0;
  const m1 = t.match(/(?:importe|monto(?: enviado)?|total)\D{0,25}?(?:\$|ARS)\s?([\d.,]+)/i)
    || t.match(/(?:\$|ARS)\s?(\d[\d.,]*)/i) || t.match(/(\d[\d.,]*)\s?ARS/i);
  if (m1) {
    let s = m1[1].replace(/[.,]$/, '');
    if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    monto = parseFloat(s);
  }
  if (!(monto > 0)) return null;

  // Destinatario / comercio
  let quien = (t.match(/(?:destinatario|beneficiario|comercio|nombre del destinatario)\s*:?\s+(?:fecha y hora\s+)?([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'. ]{2,50}?)(?=\s+(?:cbu|cvu|cuit|cuil|alias|fecha|llave|n[uú]mero|banco|importe|monto|\d)|[.|]|$)/i) || [])[1]
    || (t.match(/(?:transferencia|pago|enviaste [\d.,]+ ars) a ([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ ]{2,50}?)(?=[.,]|\s+hemos|$)/i) || [])[1]
    || (t.match(/(?:\$|ARS)\s?[\d.,]+\s+(?:a|en)\s+([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'. ]{1,50}?)(?=\s+(?:con|por|desde)\b|[.,|]|$)/i) || [])[1]
    || '';
  quien = quien.replace(/^(?:(?:fecha y hora|fecha|hora)\s+)+/i, '').trim();
  if (quien && esPropio(quien, t)) return null; // transferencia entre cuentas propias
  const concepto = (t.match(/concepto\s+\$?\s?[\d.,]*\s*([A-Za-zÁÉÍÓÚÑáéíóúñ][^.|]{1,30}?)(?=\s+si no fuiste|\s{2}|[.|]|$)/i) || [])[1];
  const nota = concepto && !/^(varios|si no)/i.test(concepto) ? concepto.trim() : '';
  const texto = (quien || (ingreso ? 'Cobro' : 'Pago')) + (nota ? ' - ' + nota : '');

  let cat = ingreso ? 'Extra' : (/transfer/.test(n) ? 'Transferencias' : 'Otros');
  if (!ingreso) {
    const busca = sinAcentos(texto + ' ' + asunto);
    for (let i = 0; i < CATEGORIAS.length; i++) if (CATEGORIAS[i][0].test(busca)) { cat = CATEGORIAS[i][1]; break; }
  }
  return { tipo: ingreso ? 'Ingreso' : 'Gasto', monto: monto, quien: texto.slice(0, 60), cat: cat };
}

// ---------------------------------------------------------------- Vencimientos (diario)
function revisarVencimientos() {
  const ss = SpreadsheetApp.openById(HOJA_ID);
  const hoja = ss.getSheetByName('Vencimientos');
  const movs = ss.getSheetByName('Movimientos');
  const ultima = hoja.getRange('A:A').getValues().filter(function (v) { return v[0] !== ''; }).length;
  if (ultima < 2) return;
  const filas = hoja.getRange(2, 1, ultima - 1, 8).getValues();   // A:H
  const hoy = soloFecha(new Date());
  const avisos = [];
  filas.forEach(function (f, i) {
    const [concepto, monto, cat, vence, aviso, repite, , estado] = f;
    if (!concepto || !(vence instanceof Date)) return;
    const celdaEstado = hoja.getRange(i + 2, 8);
    if (estado === 'Pagado' && celdaEstado.getNote() !== 'registrado') {
      agregarMovimiento(movs, hoy, 'Gasto', concepto, cat || 'Otros', Number(monto) || 0, 'Pagado', 'Vencimiento');
      if (repite === 'Mensual') {
        const prox = new Date(vence.getFullYear(), vence.getMonth() + 1, 1);
        const ultimoDia = new Date(prox.getFullYear(), prox.getMonth() + 1, 0).getDate();
        prox.setDate(Math.min(vence.getDate(), ultimoDia));
        hoja.getRange(i + 2, 4).setValue(prox);
        celdaEstado.setValue('Pendiente');
      } else {
        celdaEstado.setNote('registrado');
      }
      return;
    }
    if (estado !== 'Pagado') {
      const dias = Math.round((soloFecha(vence) - hoy) / 86400000);
      if (dias <= (Number(aviso) || 0)) avisos.push({ concepto: concepto, monto: monto, dias: dias, vence: vence });
    }
  });
  if (!avisos.length) return;
  avisos.sort(function (a, b) { return a.dias - b.dias; });
  const pesos = function (n) { return '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR'); };
  const cuando = function (d) { return d < 0 ? 'venció hace ' + (-d) + ' día' + (d === -1 ? '' : 's') : d === 0 ? 'vence HOY' : d === 1 ? 'vence mañana' : 'vence en ' + d + ' días'; };
  const lineas = avisos.map(function (a) {
    return '<tr><td style="padding:6px 12px 6px 0"><b>' + a.concepto + '</b></td><td style="padding:6px 12px 6px 0">' + pesos(a.monto) +
      '</td><td style="padding:6px 0;color:' + (a.dias <= 0 ? '#B5463A' : '#B7791F') + '">' + cuando(a.dias) + ' (' + Utilities.formatDate(a.vence, ZONA, 'dd/MM') + ')</td></tr>';
  }).join('');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: 'Vencimientos: ' + avisos.map(function (a) { return a.concepto; }).join(', '),
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px"><p>Tenés estos vencimientos cerca:</p><table>' + lineas +
      '</table><p style="color:#73726C">Cuando lo pagues, marcalo como <b>Pagado</b> en la pestaña Vencimientos de tu planilla Mis Finanzas.</p></div>'
  });
}

// ---------------------------------------------------------------- Instalación
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarMails').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('revisarVencimientos').timeBased().atHour(9).everyDays(1).inTimezone(ZONA).create();
  revisarMails();
}
