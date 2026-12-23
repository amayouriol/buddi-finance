# Buddi: auditoría de funcionalidades y orden de construcción

Fecha: 20 dic 2026. Fuente: código de `buddi-finance` (index.html, app.js, migraciones) y docs del repo.

## Lo que ya existe

| Área | Estado |
|---|---|
| Overview: saldo total, "te deben", movimientos recientes, dona de gasto por categoría, actividad compartida | Hecho |
| Transacciones: gasto, ingreso, reembolso, transferencia misma moneda, ajustes; edición; búsqueda, filtros y CSV | Hecho |
| Cuentas: grupos de cuentas, arrastrar y reordenar (mouse y táctil), multimoneda USD/PEN | Hecho (en revisión por otro hilo) |
| Gastos compartidos: grupos, personas sin cuenta, quién pagó, split editable, pagos parciales/totales, detalle de grupo | Hecho |
| Presupuestos mensuales por categoría y moneda | Hecho |
| Captura con IA: texto/voz y foto de recibo → borrador editable (Gemini local) | Hecho (prototipo) |
| Importador Excel/CSV con revisión, transferencias emparejadas e idempotencia | Hecho (validación en otro hilo) |
| Onboarding, login OTP por email local, PWA instalable | Hecho |

## Lo que falta

1. **Website con hero**: no existía. → *Construido hoy* en `website/`.
2. **Presupuesto diario** ("puedes gastar hoy"): no existe. Solo hay presupuestos mensuales por categoría.
3. **Tablero tipo Money Manager**: falta la vista diaria/calendario con ingresos, gastos y total por día y por mes.
4. **Gráficos**: solo hay la dona del mes. Faltan tendencia mensual, ingresos vs. gastos y selector de periodo (el "This month" es texto fijo).
5. **Insights**: no existen (comparaciones mes a mes, categorías que se dispararon, avisos de presupuesto).
6. **Buddy Chat**: no existe. Hoy la IA solo crea borradores de transacciones; no responde preguntas.
7. Pendientes menores visibles: botón "···" del saldo sin acción, tarjeta "upgrade" en la barra lateral sin función.

## Orden propuesto (MVP primero)

1. **Website con hero** — sin datos, sin riesgo. ✅ Hecho.
2. **Presupuesto diario** — usa presupuestos existentes; solo lectura. ✅ Hecho (20 dic).
3. **Tablero diario/calendario (Money Manager simple)** — lectura sobre transacciones existentes. ✅ Hecho (20 dic).
4. **Gráficos**: tendencia e ingresos vs. gastos por moneda, con selector de periodo.
5. **Insights** — reglas simples primero (sin IA), sobre los mismos cálculos.
6. **Buddy Chat** — al final, porque depende de 2–5 y de la función de IA local.
7. **Pulido de UX** general.

Los pasos 2–5 solo leen datos; no modifican cuentas, transacciones ni reglas contables. Conviene empezarlos cuando el hilo de cuentas/historial deje de tocar `app.js`, para evitar choques en el mismo archivo.

## Requisito de diseño: menos registro manual, menos errores (Andrea, 20 dic)

Registrar a mano causó errores reales: anotar un pago en la moneda equivocada (un pago de 249 que era en soles) o elegir mal la cuenta. Toda funcionalidad nueva debe reducir esa fricción.

- La moneda sale siempre de la cuenta elegida; nunca se escribe aparte. ✅ El formulario ya lo hacía; ahora además muestra junto al monto "in PEN (S/)" o "in USD ($)".
- Aviso si hay dos cuentas con el mismo nombre en distintas monedas (p. ej. "Wallet" en PEN y USD). ✅ Hecho.
- Aviso si el monto es mucho mayor de lo normal para esa cuenta (más de 2.5 veces el percentil 90 de su historial). ✅ Hecho. No bloquea el guardado.
- Pendiente (pulido de UX): elegir la cuenta antes que el monto, recordar la última cuenta usada por categoría y sugerirla.
- Pendiente (necesita definir la regla contable con Andrea): el cambio de moneda como transferencia entre monedas (monto que sale en una moneda y monto que entra en otra, con el tipo de cambio implícito). ✅ Hecho (22 dic).

## Arreglos de botones y secciones (20 dic)

- El fondo de las ventanas (agregar transacción, etc.) era negro sólido y tapaba todo: ahora es semitransparente.
- "···" del saldo total no hacía nada: ahora abre Cuentas.
- "Explore the vision" solo mostraba un aviso: ahora abre el website.
- "+ Add a person" solo mostraba un aviso: ahora abre "Crear grupo" para agregar personas.
- La flecha "⌄" del espacio de trabajo parecía un menú que no existe: se quitó.
- "This month" parecía un selector y no lo era: ahora es texto.
- "Good morning" salía a cualquier hora: ahora cambia según la hora.
- La barra de "Spent this month" siempre estaba vacía: ahora muestra el % de presupuesto usado.
- Contador de "Shared with you" y "X people owe you" contaba dos veces a la misma persona si debía en dos monedas: ahora cuenta personas.
- El botón de perfil cerraba sesión sin decirlo: ahora dice "Sign out".
- El mes actual se calculaba en hora UTC (cerca de medianoche de fin de mes podía mostrar el mes siguiente): ahora usa la hora local.

## Plan de valor diferencial (Andrea, 21 dic)

La apuesta: convertir años de Excel en métricas propias, en soles y dólares, incluyendo lo compartido. Plan completo: https://claude.ai/artifact/KkN9ZSxCYhYDno7zBENt7W

1. **Página de persona** — movimientos de los últimos 30 días, iconos y evolución del saldo. Solo lectura. ✅ Hecho (21 dic).
2. **Ahorro mensual y tipo de cambio** — ✅ Hecho (22 dic), en la sección Statistics. Ahorro = ingresos menos gastos propios; transferencias, préstamos y cobros no cuentan. Comprar dólares es una transferencia con dos montos. Las compras antiguas, importadas como dos transferencias, solo se enlazan (en la nota) cuando Andrea confirma cada una.
3. **Suscripciones activas y división proactiva** — reglas locales; las sugerencias nunca se guardan solas.
4. **Métricas creadas con IA** — la IA arma la receta y Buddi calcula los números. Antes hay que decidir qué puede ver la IA.
5. **Casa** — precios unitarios desde fotos de recibos. Antes, probar con 10 recibos y autorizar el envío de fotos.

Reglas: soles y dólares sin convertir, salvo en Statistics con "Together, in USD" (usa el valor en dólares de cada registro o la compra de dólares más cercana, nunca la tasa de hoy), transferencias fuera de ingresos y gastos, y nada a servicios externos sin permiso de Andrea.

## Préstamos y cronograma (Andrea, 22 dic)

- El dinero recibido por un préstamo usa la categoría "Loan": mueve el saldo de la cuenta, no los ingresos ni los gastos. ✅ Hecho (22 dic).
- Futuro: sección de préstamos dentro de Cuentas (estudios, hipotecario u otro crédito) con el saldo pendiente, el periodo de gracia y el cronograma de cuotas por fecha.
- Regla por confirmar antes de construirlo: en cada cuota, el capital baja la deuda y solo los intereses y comisiones cuentan como gasto.
