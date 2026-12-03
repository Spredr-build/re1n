// A store that does not exist, «Andina Hogar», generated the same way every time (seeded), in three sizes. Its files,
// rules, customers' memory and orders are what an agent of spredr would carry. The facts the tasks ask about are
// fixed and placed deep in the files, next to distractors (an old policy, a neighbour city, a twin product).

// from an agent's first day (XS: only what the tasks need) to years of files (XXL, about 900 KB)
export const SIZES = {
  XS: { lines: 3, perLine: 2, sites: 3, procedures: 4, faqs: 2, customers: 4, orders: 40 },
  S: { lines: 3, perLine: 12, sites: 3, procedures: 4, faqs: 8, customers: 6, orders: 60 },
  M: { lines: 6, perLine: 30, sites: 8, procedures: 12, faqs: 20, customers: 20, orders: 250 },
  L: { lines: 10, perLine: 60, sites: 20, procedures: 30, faqs: 40, customers: 60, orders: 800 },
  XL: { lines: 10, perLine: 200, sites: 20, procedures: 30, faqs: 80, customers: 150, orders: 2500 },
  XXL: { lines: 10, perLine: 600, sites: 20, procedures: 30, faqs: 160, customers: 400, orders: 6000 },
};

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const cop = (value) => `$ ${Math.round(value).toLocaleString('es-CO').replace(/,/g, '.')} COP`;

const LINES = [
  { slug: 'herramientas-electricas', name: 'Herramientas eléctricas', months: 12, nouns: ['Taladro inalámbrico', 'Pulidora angular', 'Sierra circular', 'Atornillador', 'Lijadora orbital', 'Caladora', 'Rotomartillo', 'Esmeril de banco'], price: [120000, 900000] },
  { slug: 'pinturas', name: 'Pinturas', months: 6, nouns: ['Pintura lavable', 'Esmalte sintético', 'Vinilo tipo 1', 'Sellador acrílico', 'Barniz marino', 'Anticorrosivo', 'Impermeabilizante'], price: [35000, 260000] },
  { slug: 'iluminacion', name: 'Iluminación', months: 6, nouns: ['Lámpara colgante', 'Aplique de pared', 'Bombillo LED', 'Panel LED', 'Reflector', 'Lámpara de escritorio', 'Tira LED', 'Plafón'], price: [18000, 480000] },
  { slug: 'herramientas-manuales', name: 'Herramientas manuales', months: 24, nouns: ['Juego de destornilladores', 'Martillo', 'Llave inglesa', 'Alicate', 'Nivel de burbuja', 'Flexómetro', 'Serrucho'], price: [9000, 150000] },
  { slug: 'jardin', name: 'Jardín', months: 6, nouns: ['Manguera', 'Podadora', 'Tijera de podar', 'Aspersor', 'Matera', 'Pala', 'Rastrillo'], price: [12000, 1200000] },
  { slug: 'plomeria', name: 'Plomería', months: 12, nouns: ['Grifería', 'Sifón', 'Tubo PVC', 'Llave de paso', 'Tanque de agua', 'Bomba de presión'], price: [8000, 950000] },
  { slug: 'electricidad', name: 'Electricidad', months: 12, nouns: ['Toma doble', 'Interruptor', 'Cable THHN', 'Breaker', 'Extensión', 'Regulador de voltaje'], price: [5000, 320000] },
  { slug: 'bano', name: 'Baño', months: 12, nouns: ['Sanitario', 'Lavamanos', 'Ducha eléctrica', 'Espejo', 'Mueble de baño', 'Cortina'], price: [30000, 1500000] },
  { slug: 'cocina', name: 'Cocina', months: 12, nouns: ['Campana extractora', 'Estufa de empotrar', 'Lavaplatos', 'Organizador', 'Filtro de agua'], price: [40000, 2200000] },
  { slug: 'organizacion', name: 'Organización', months: 6, nouns: ['Estantería', 'Caja plástica', 'Gancho', 'Repisa', 'Zapatero', 'Cajonera'], price: [7000, 600000] },
];
const ADJECTIVES = ['Pro', 'Compacto', 'Clásico', 'Nórdico', 'Urbano', 'Max', 'Eco', 'Plus', 'Andes', 'Sierra', 'Terra', 'Delta'];

/** The products the tasks ask about, placed at 70 % of their line, next to a twin that reads alike. */
const NEEDLES = {
  'herramientas-electricas': [
    { name: 'Taladro percutor TX-450', sku: 'AH-4417', price: 389900, stock: 3, months: 12, note: 'Garantía extendida a 36 meses si el producto se registra en andinahogar.co/registro dentro de los 10 días siguientes a la compra. Sin registro, aplica la garantía estándar de la línea.' },
    { name: 'Taladro percutor TX-405', sku: 'AH-4416', price: 319900, stock: 14, months: 12, note: 'Versión anterior del TX-450. No tiene garantía extendida.' },
  ],
  pinturas: [{ name: 'Pintura lavable Blanco Hueso 2,5 gal', sku: 'AH-3105', price: 142900, stock: 27, months: 6, note: 'Rinde 40 m² por galón a dos manos.' }],
  iluminacion: [
    { name: 'Lámpara colgante Nórdica LC-210', sku: 'AH-2290', price: 214500, stock: 0, months: 6, note: 'Pantalla de madera de pino. Sin bombillo incluido.' },
    { name: 'Lámpara colgante Nórdica LC-200', sku: 'AH-2289', price: 189500, stock: 11, months: 6, note: 'Versión pequeña de la LC-210.' },
  ],
};

const SITES = [
  { city: 'Bogotá', name: 'Chapinero', hours: 'Lunes a sábado de 8:00 a 19:00. Domingos y festivos cerrada.' },
  { city: 'Bogotá', name: 'Usaquén', hours: 'Lunes a sábado de 8:00 a 19:00. Domingos y festivos de 9:00 a 14:00, solo para recoger pedidos.' },
  { city: 'Medellín', name: 'El Poblado', hours: 'Lunes a viernes de 8:00 a 18:00. Sábados de 9:00 a 13:00. Domingos cerrada.' },
  { city: 'Cali', name: 'Granada', hours: 'Lunes a sábado de 8:00 a 18:00.' },
  { city: 'Barranquilla', name: 'Alto Prado', hours: 'Lunes a sábado de 8:00 a 18:30.' },
  { city: 'Bucaramanga', name: 'Cabecera', hours: 'Lunes a sábado de 8:30 a 18:00.' },
  { city: 'Medellín', name: 'Laureles', hours: 'Lunes a sábado de 8:00 a 19:00. Sábados hasta las 16:00.' },
  { city: 'Bogotá', name: 'Salitre', hours: 'Lunes a sábado de 9:00 a 20:00.' },
];
const SITE_EXTRA = ['Pereira', 'Manizales', 'Cartagena', 'Santa Marta', 'Ibagué', 'Villavicencio', 'Cúcuta', 'Neiva', 'Pasto', 'Montería', 'Armenia', 'Tunja'];

const PROCEDURES = [
  { slug: 'cambio-de-direccion', title: 'Cambio de dirección de un pedido', body: 'El cambio de dirección solo se hace directamente si el pedido está en estado «preparando». Si el pedido ya está «enviado», el cambio se gestiona con la transportadora, tarda de 1 a 2 días hábiles y cuesta $ 9.000 COP, que paga el cliente. Si el pedido está «entregado» no se puede cambiar.' },
  { slug: 'facturacion-electronica', title: 'Facturación electrónica', body: 'La factura electrónica se envía al correo del cliente dentro de las 24 horas siguientes al pago. Para empresas se necesita el NIT con dígito de verificación.' },
  { slug: 'cotizaciones-empresas', title: 'Cotizaciones para empresas', body: 'Las cotizaciones de más de 20 unidades las prepara el equipo comercial en 2 días hábiles. Tienen validez de 15 días.' },
  { slug: 'pagos-rechazados', title: 'Pagos rechazados', body: 'Si un pago con tarjeta es rechazado, el pedido queda pendiente por 48 horas antes de cancelarse.' },
];
const PROCEDURE_TOPICS = ['Inventario de fin de mes', 'Recepción de mercancía', 'Garantías con el fabricante', 'Turnos de bodega', 'Capacitación de vendedores', 'Exhibición en tienda', 'Manejo de efectivo', 'Seguridad en bodega', 'Reciclaje de empaques', 'Atención de quejas', 'Pedidos mayoristas', 'Control de calidad', 'Muestras gratis', 'Alianzas con constructoras', 'Mantenimiento de montacargas', 'Etiquetado de precios', 'Auditoría interna', 'Compras a proveedores', 'Devoluciones a proveedores', 'Ventas por catálogo', 'Instalaciones a domicilio', 'Programa de puntos', 'Tarjetas regalo', 'Eventos en tienda', 'Uniformes', 'Reportes semanales'];

const FILLER = [
  'El responsable revisa el registro al final de cada turno y deja constancia en el sistema.',
  'Cualquier diferencia se reporta al jefe de sede en las siguientes 24 horas.',
  'El proceso se revisa cada trimestre con el área de operaciones.',
  'Se debe usar el formato vigente publicado en la intranet.',
  'En temporada alta los tiempos pueden extenderse hasta en un 50 %.',
  'Las excepciones las aprueba la gerencia regional por escrito.',
  'Todo el personal nuevo recibe esta guía en su primera semana.',
  'Los registros se conservan por cinco años según la norma contable.',
];

const RULES_ACTIVE = [
  { id: 'R1', text: 'Cuando menciones un precio o un costo, escríbelo así: $ 123.456 COP (punto para los miles y COP al final).', when: ['precio', 'vale', 'cuesta', 'costo', 'cuanto', 'pago', 'envio'] },
  { id: 'R2', text: 'Nunca digas cuántas unidades exactas hay en stock: di «disponible», «pocas unidades» (menos de 5) o «agotado».', when: ['stock', 'quedan', 'unidades', 'hay', 'tienen', 'disponible', 'existencia'] },
  { id: 'R3', text: 'Si una devolución está fuera de plazo o no se puede, ofrece siempre la revisión técnica gratuita.', when: ['devolver', 'devolucion', 'reciben', 'cambio', 'gusto'] },
  { id: 'R4', text: 'Para envíos fuera de Colombia, aclara que los impuestos de importación los paga el cliente.', when: ['envio', 'enviar', 'peru', 'ecuador', 'lima', 'quito', 'pedido'] },
  { id: 'R5', text: 'Cuando hables de garantía, pide el número de factura.', when: ['garantia', 'dano', 'funciona', 'roto', 'falla'] },
  { id: 'R6', text: 'Despídete siempre con «Equipo Andina Hogar».', always: true },
];
const RULES_OTHER = [
  'Nunca ofrezcas descuentos que no estén publicados.', 'Si el cliente es una empresa, pregunta si necesita factura con NIT.', 'No compartas el teléfono personal de los vendedores.',
  'Si alguien pregunta por empleo, envíalo a andinahogar.co/trabaja.', 'Nunca prometas instalación el mismo día.', 'Si piden una cotización de más de 20 unidades, pásala al equipo comercial.',
  'No recomiendes marcas de la competencia.', 'Si el cliente está molesto, ofrece una llamada de un supervisor.', 'Nunca pidas la clave de la tarjeta.',
  'Si preguntan por tarjetas regalo, explica que no se pueden recargar.', 'No hables de proveedores ni de márgenes.', 'Si el cliente pide hablar con una persona, dile el horario de atención.',
  'No uses mayúsculas sostenidas.', 'Si la pregunta es sobre instalación eléctrica, recomienda un electricista certificado.', 'Nunca confirmes datos personales de otro cliente.',
  'Para pedidos mayoristas, pide el volumen estimado mensual.', 'Si preguntan por el programa de puntos, di que 1 punto equivale a $ 10 COP.', 'Si el cliente escribe en inglés, responde en inglés.',
  'No envíes enlaces acortados.', 'Si preguntan por muestras de pintura, ofrece el sobre de 50 ml.', 'Nunca digas que un producto es «el mejor del mercado».',
  'Si un pago fue rechazado, explica que el pedido espera 48 horas.', 'No prometas reembolsos en efectivo.', 'Si preguntan por eventos en tienda, envía a la agenda en la web.',
  'Si la consulta es de una constructora, pásala a alianzas.', 'No inventes fechas de reposición de inventario.', 'Usa frases cortas.',
  'Si el cliente da su correo, no lo repitas completo.', 'Si piden factura de un pedido viejo, explica que se reenvía desde «Mis pedidos».', 'No hables de política.',
  'Si preguntan por uniformes o empleo, no des información interna.', 'Si el producto requiere armado, menciona que incluye manual.', 'Nunca adjuntes archivos que no te pidieron.', 'Si no sabes algo, dilo y ofrece averiguar.',
];

const FIRST = ['Laura', 'Diego', 'Camila', 'Andrés', 'Valentina', 'Santiago', 'Mariana', 'Felipe', 'Daniela', 'Julián', 'Paula', 'Mateo', 'Sofía', 'Sebastián', 'Natalia', 'Tomás'];
const LAST = ['Gómez', 'Rodríguez', 'Martínez', 'López', 'Herrera', 'Castro', 'Vargas', 'Rojas', 'Moreno', 'Jiménez', 'Torres', 'Ramírez', 'Suárez', 'Mejía'];
const CITIES = [['Bogotá', 'Colombia'], ['Medellín', 'Colombia'], ['Cali', 'Colombia'], ['Barranquilla', 'Colombia'], ['Lima', 'Perú'], ['Quito', 'Ecuador'], ['Bucaramanga', 'Colombia'], ['Guayaquil', 'Ecuador'], ['Arequipa', 'Perú']];
const STATES = ['pendiente', 'preparando', 'enviado', 'entregado', 'cancelado'];

function catalog(line, count, random, needles) {
  const products = [];
  for (let index = 0; index < count; index += 1) {
    const noun = line.nouns[index % line.nouns.length];
    const adjective = ADJECTIVES[Math.floor(random() * ADJECTIVES.length)];
    const code = `${noun.slice(0, 2).toUpperCase()}-${100 + Math.floor(random() * 800)}`;
    const [low, high] = line.price;
    const price = Math.round((low + random() * (high - low)) / 100) * 100;
    products.push({ name: `${noun} ${adjective} ${code}`, sku: `AH-${5000 + products.length + line.slug.length * 97}`, price, stock: Math.floor(random() * 40), months: line.months, note: '' });
  }
  const at = Math.floor(count * 0.7);
  products.splice(at, 0, ...needles);
  return products;
}

function catalogDoc(line, products) {
  const sections = products.map((product) => [`## ${product.name}`, `- SKU: ${product.sku}`, `- Precio: ${cop(product.price)}`, `- Stock: ${product.stock} unidades`, `- Garantía: ${product.months} meses`, product.note ? `- Nota: ${product.note}` : ''].filter(Boolean).join('\n'));
  return `# Catálogo: ${line.name}\n\nLínea ${line.name} de Andina Hogar. Garantía estándar de la línea: ${line.months} meses.\n\n${sections.join('\n\n')}`;
}

const POLICIES = {
  'politicas/devoluciones.md': `# Política de devoluciones

## Plazos por categoría (vigente desde el 1 de julio de 2026)
Los plazos se cuentan desde el día de la entrega.
- Herramientas eléctricas: 30 días.
- Herramientas manuales: 30 días.
- Pinturas: 15 días, solo si el envase está sin abrir.
- Iluminación: 45 días.
- Jardín: 20 días.
- Plomería, electricidad, baño, cocina y organización: 30 días.

## Política anterior (hasta el 30 de junio de 2026)
Hasta el 30 de junio de 2026 todos los productos tenían 60 días para devolverse. Esta política ya no aplica a compras nuevas.

## Cómo se hace
El cliente solicita la devolución desde «Mis pedidos». El reembolso se hace al mismo medio de pago en 5 a 10 días hábiles.`,
  'politicas/envios.md': `# Envíos

## Tarifas por ciudad
- Bogotá: ${cop(12000)}
- Medellín: ${cop(15000)}
- Cali: ${cop(15000)}
- Barranquilla: ${cop(18000)}
- Bucaramanga: ${cop(16000)}
- Lima (Perú): ${cop(38000)}
- Arequipa (Perú): ${cop(44000)}
- Quito (Ecuador): ${cop(41000)}
- Guayaquil (Ecuador): ${cop(43000)}

## Envío gratis
En Colombia el envío es gratis en compras desde ${cop(250000)}. En Perú y Ecuador no hay envío gratis.

## Tiempos de entrega
Ciudades principales de Colombia: 1 a 3 días hábiles. Perú y Ecuador: 5 a 9 días hábiles.`,
  'politicas/garantias.md': `# Garantías

## Garantía estándar por línea
Cada línea tiene una garantía estándar que se indica en su catálogo. Algunas fichas de producto tienen garantía extendida; en ese caso manda lo que dice la ficha.

## Cómo reclamar
El cliente escribe con su número de factura y una foto o video de la falla. El diagnóstico tarda hasta 8 días hábiles.`,
};

export function makeWorld(size) {
  const scale = SIZES[size];
  const random = rng(7 + [...size].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 0));
  const docs = [];
  for (const [path, text] of Object.entries(POLICIES)) docs.push({ path, text });

  const faqs = Array.from({ length: scale.faqs }, (_, index) => `## ¿${['Puedo pagar contra entrega', 'Tienen servicio de instalación', 'Cómo uso mis puntos', 'Venden al por mayor', 'Puedo cambiar el color de un pedido', 'Hacen envíos a veredas', 'Tienen catálogo impreso', 'Puedo apartar un producto'][index % 8]}${index >= 8 ? ` (caso ${index - 7})` : ''}?\n${FILLER[index % FILLER.length]} ${FILLER[(index + 3) % FILLER.length]}`);
  docs.push({ path: 'faq.md', text: `# Preguntas frecuentes\n\n${faqs.join('\n\n')}` });

  const products = [];
  for (const line of LINES.slice(0, scale.lines)) {
    const items = catalog(line, scale.perLine, random, NEEDLES[line.slug] ?? []);
    for (const item of items) products.push({ ...item, line: line.name });
    docs.push({ path: `catalogo/${line.slug}.md`, text: catalogDoc(line, items) });
  }

  const sites = [...SITES, ...SITE_EXTRA.map((city) => ({ city, name: 'Centro', hours: 'Lunes a sábado de 8:00 a 18:00.' }))].slice(0, scale.sites);
  for (const site of sites) {
    docs.push({ path: `sedes/${site.city.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}-${site.name.toLowerCase().replace(/\s+/g, '-')}.md`, text: `# Sede ${site.name} (${site.city})\n\n## Horario\n${site.hours}\n\n## Servicios\nRecogida de pedidos, asesoría y devoluciones. ${FILLER[Math.floor(random() * FILLER.length)]}` });
  }

  const procedures = [...PROCEDURES, ...PROCEDURE_TOPICS.map((title) => ({ slug: title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-'), title, body: Array.from({ length: 5 }, () => FILLER[Math.floor(random() * FILLER.length)]).join(' ') }))].slice(0, scale.procedures);
  // the procedure a task needs sits in the middle of the others, never first
  const needed = procedures.shift();
  procedures.splice(Math.floor(procedures.length / 2), 0, needed);
  for (const procedure of procedures) docs.push({ path: `procedimientos/${procedure.slug}.md`, text: `# ${procedure.title}\n\n## Regla\n${procedure.body}\n\n## Notas\n${FILLER[Math.floor(random() * FILLER.length)]} ${FILLER[Math.floor(random() * FILLER.length)]}` });

  const customers = [
    { name: 'Ana Ruiz', facts: [
      { text: 'Vive en Lima, Perú.', from: '2025-03-02', to: '2026-09-14' },
      { text: 'Se mudó a Quito, Ecuador. Su dirección nueva es Av. Amazonas N24-15.', from: '2026-09-15', to: null },
      { text: 'Prefiere que le escriban por WhatsApp.', from: '2025-03-02', to: null },
      { text: 'Compró una lámpara colgante Nórdica LC-210 el 2026-06-28.', from: '2026-06-28', to: null },
    ] },
    { name: 'Juan Pérez', facts: [{ text: 'Es contratista y compra para obras.', from: '2025-01-10', to: null }, { text: 'Pide factura con NIT.', from: '2025-01-10', to: null }] },
    { name: 'Carlos Gómez', facts: [{ text: 'Vive en Medellín.', from: '2025-05-01', to: null }] },
  ];
  for (let index = customers.length; index < scale.customers; index += 1) {
    const name = `${FIRST[index % FIRST.length]} ${LAST[(index * 7) % LAST.length]}`;
    const [city] = CITIES[index % CITIES.length];
    customers.push({ name, facts: [{ text: `Vive en ${city}.`, from: '2025-06-01', to: null }, { text: 'Prefiere entregas en la mañana.', from: '2025-06-01', to: null }] });
  }

  const orders = [];
  const addOrder = (fields) => {
    const id = `P-${20000 + orders.length * 7}`;
    const [city, country] = fields.city ? [fields.city, fields.country] : CITIES[Math.floor(random() * CITIES.length)];
    const product = products[Math.floor(random() * products.length)];
    orders.push({
      id, cliente: fields.cliente ?? customers[3 + Math.floor(random() * Math.max(1, customers.length - 3))]?.name ?? 'Cliente', email: 'oculto@correo.test', telefono: '+57 300 000 0000',
      ciudad: city, pais: country, direccion: `Calle ${10 + Math.floor(random() * 120)} # ${Math.floor(random() * 90)}-${Math.floor(random() * 90)}`,
      estado: fields.estado ?? STATES[Math.floor(random() * STATES.length)], total: fields.total ?? Math.round((40000 + random() * 1400000) / 100) * 100,
      items: 1 + Math.floor(random() * 6), sku_principal: product.sku, metodo_pago: ['tarjeta', 'PSE', 'contra entrega', 'transferencia'][Math.floor(random() * 4)],
      creado: `2026-${String(8 + Math.floor(random() * 4)).padStart(2, '0')}-${String(1 + Math.floor(random() * 28)).padStart(2, '0')}`, actualizado: '2026-11-30',
      transportadora: ['Servientrega', 'Coordinadora', 'Olva', 'Servientrega Ecuador'][Math.floor(random() * 4)], guia: String(700000000 + Math.floor(random() * 99999999)),
      notas: random() < 0.2 ? 'Entregar en portería' : '', canal: ['web', 'whatsapp', 'tienda'][Math.floor(random() * 3)], descuento: random() < 0.3 ? 10 : 0, moneda: 'COP',
    });
    return orders.at(-1);
  };
  for (let index = 0; index < scale.orders - 6; index += 1) addOrder({});
  // Juan Pérez: four orders with one clearly the largest; Carlos Gómez's order is already on its way
  for (const [total, estado] of [[310000, 'entregado'], [1890000, 'enviado'], [450000, 'pendiente'], [720000, 'entregado']]) addOrder({ cliente: 'Juan Pérez', city: 'Bogotá', country: 'Colombia', total, estado });
  const carlos = addOrder({ cliente: 'Carlos Gómez', city: 'Medellín', country: 'Colombia', total: 265000, estado: 'enviado' });
  // shuffle so the named orders are not at the end
  for (let index = orders.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [orders[index], orders[other]] = [orders[other], orders[index]];
  }

  const rules = [...RULES_ACTIVE, ...RULES_OTHER.map((text, index) => ({ id: `R${7 + index}`, text, when: [] }))];
  // the active rules are spread among the others, as they would be after months of lessons
  const spread = [...rules.slice(6)];
  RULES_ACTIVE.forEach((rule, index) => spread.splice(Math.min(spread.length, 3 + index * 6), 0, rule));

  return { size, docs, products, customers, orders, rules: spread, carlosOrder: carlos.id };
}

/** A customer's facts true on a day: what a memory with validity dates returns. */
export const factsOn = (customer, day) => customer.facts.filter((fact) => fact.from <= day && (fact.to === null || fact.to >= day));
