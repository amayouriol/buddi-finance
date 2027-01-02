# Buddi — Incorporación de un amigo y reconciliación de gastos compartidos

**Estado:** Propuesta funcional para revisar con Claude  
**Alcance:** Documentar el flujo. No implica cambios en el MVP ni en el código.

## 1. Problema que queremos evitar

Una persona (por ejemplo, Andrea) ya usa Buddi y tiene gastos compartidos registrados con otra persona (Yarela). Andrea invita a Yarela por correo y Yarela acepta la invitación para vincularse a esos gastos.

Yarela recién está creando su cuenta. Después de aceptar, importa un CSV con sus movimientos bancarios personales.

Algunos movimientos del CSV podrían corresponder a gastos que Andrea ya registró como compartidos. Si Buddi importa ambos registros como gastos independientes, Yarela podría ver el mismo gasto dos veces y sus totales quedarían incorrectos.

**Requisito principal: vincular el historial compartido no debe modificar el saldo final que Yarela trae de su importación bancaria.**

## 2. Flujo propuesto

1. **Andrea envía la invitación.** Selecciona a Yarela y solicita compartir el historial de gastos compartidos que ya tiene registrado con ella.
2. **Yarela acepta.** La aceptación es necesaria antes de vincular o mostrarle el historial compartido.
3. **Yarela importa su CSV personal.** Buddi procesa sus transacciones y registra la fecha de cierre o la última fecha incluida en la importación.
4. **Buddi busca posibles coincidencias.** Compara los movimientos del CSV con los gastos compartidos históricos en los que participa Yarela.
5. **Yarela revisa las coincidencias.** Buddi sugiere vínculos, pero no debe asumir que dos movimientos son iguales solo porque tienen una fecha o un monto parecido.
6. **Buddi conserva los registros y evita duplicar su impacto.** Una coincidencia confirmada se vincula al gasto compartido existente; no se crea un segundo gasto por el mismo movimiento.
7. **La cuenta queda sincronizada.** Los movimientos posteriores a la fecha de cierre de la importación podrán incorporarse como actividad nueva, siguiendo las reglas normales de importación.

## 3. Ejemplo: Spotify compartido

Andrea registró un gasto compartido de Spotify por **$20**, dividido entre dos personas:

- Andrea: $10 de responsabilidad.
- Yarela: $10 de responsabilidad.
- Gasto original: un solo registro de $20.

Cuando Yarela se une e importa su CSV, Buddi podría encontrar un movimiento de Spotify en su archivo.

Si corresponde al mismo gasto, Yarela puede confirmar la coincidencia. Buddi debe vincular el movimiento bancario con el gasto compartido existente, en vez de contabilizarlo otra vez como un gasto adicional.

**Importante:** el sistema debe conservar quién pagó realmente los $20. La responsabilidad de cada participante ($10) y el movimiento bancario de quien hizo el pago son datos distintos.

## 4. Regla crítica: el saldo final no debe cambiar

El saldo final de Yarela después de la incorporación debe ser el mismo que el saldo final que resultó de su CSV, siempre que no existan movimientos nuevos posteriores al cierre de esa importación.

| Concepto | Importe |
|---|---:|
| Saldo final según CSV importado | $10,000 |
| Incorporación del historial compartido anterior | $0 de variación |
| Saldo después de vincular coincidencias | **$10,000** |

Si Yarela tiene movimientos posteriores a la fecha de cierre del CSV, esos movimientos sí pueden cambiar el saldo, de acuerdo con su importe y naturaleza.

**La incorporación del historial compartido es una vinculación/reconciliación histórica, no una nueva entrada de dinero ni un nuevo gasto bancario.**

## 5. ¿Qué pasa cuando no hay coincidencia?

No se debe forzar una coincidencia ni borrar información automáticamente.

- **Movimiento del CSV sin coincidencia:** se conserva como transacción personal importada de Yarela.
- **Gasto compartido histórico sin coincidencia en el CSV:** se conserva como gasto compartido histórico. No se crea por eso un movimiento bancario personal nuevo para Yarela.
- **Coincidencia dudosa:** queda pendiente de revisión; no se modifica el saldo ni se elimina ningún registro.
- **Coincidencia confirmada:** se vinculan los registros y se evita contabilizar dos veces el mismo movimiento.

La ausencia de coincidencia no significa necesariamente que el gasto sea incorrecto: puede que la otra persona haya pagado, que el banco muestre otro descriptor o que el movimiento no esté dentro del período del CSV.

## 6. Criterios para detectar coincidencias

Buddi puede sugerir coincidencias usando varios datos:

- Fecha o rango de fechas cercano.
- Importe y moneda.
- Comercio o descripción normalizada (por ejemplo, “Spotify” y “SPOTIFY USA”).
- Quién realizó el pago.
- Participantes y parte asignada a cada persona.

La fecha y el monto por sí solos no bastan para confirmar automáticamente una coincidencia. Debe existir una revisión del usuario para los casos ambiguos.

## 7. Modelo conceptual recomendado

Mantener separados estos conceptos:

1. **Bank transaction:** movimiento importado del CSV, asociado a la cuenta de la persona que lo importó.
2. **Shared expense:** gasto original compartido, registrado una sola vez, con pagador y participantes.
3. **Participant share:** responsabilidad económica de cada participante dentro del gasto compartido.
4. **Match / reconciliation link:** relación entre un movimiento bancario y un gasto compartido cuando representan el mismo hecho económico.
5. **Import snapshot:** registro de la fecha de cierre y del saldo final de la importación, para poder comprobar que la incorporación del historial no lo alteró.

No duplicar el gasto compartido para crear una copia en la cuenta de cada participante. Cada usuario puede ver su participación desde su cuenta, pero eso no debe crear otra transacción financiera.

## 8. Reglas de aceptación (acceptance criteria)

- [ ] Yarela no ve el historial compartido hasta aceptar la invitación.
- [ ] Aceptar la invitación no importa automáticamente todos los ingresos y gastos personales de Andrea.
- [ ] La importación del CSV conserva el saldo final calculado para Yarela.
- [ ] Vincular gastos compartidos anteriores no modifica ese saldo final.
- [ ] Una coincidencia confirmada no crea un gasto duplicado.
- [ ] Los casos dudosos requieren revisión; no se eliminan ni se fusionan automáticamente.
- [ ] Un gasto compartido que no aparece en el CSV no se convierte automáticamente en una transacción bancaria personal.
- [ ] Los movimientos posteriores a la fecha de cierre de la importación se pueden incorporar como actividad nueva.
- [ ] El sistema conserva el pagador real, el importe total y la parte correspondiente a cada participante.
- [ ] Los pagos para saldar deudas (settlements) no se cuentan como gastos nuevos.

## 9. Preguntas para revisar con Claude antes de implementar

1. ¿Cómo calcula actualmente Buddi el saldo final: a partir de movimientos bancarios, de transacciones manuales o de ambos?
2. ¿El CSV contiene un saldo de cierre explícito o Buddi calcula el saldo a partir de los movimientos importados?
3. ¿Cómo se identifica actualmente el pagador de un gasto compartido?
4. ¿Cómo se representa en la base de datos el gasto original y la división entre participantes?
5. ¿Cómo evitar que un mismo movimiento bancario quede contabilizado dos veces si se vincula a un gasto compartido?
6. ¿Qué debe ocurrir si el CSV de Yarela contiene el pago completo de $20, pero el gasto compartido ya asignaba $10 a cada participante?
7. ¿Cómo manejar importaciones futuras o períodos CSV que se solapan con importaciones anteriores?

## 10. Instrucción para la revisión

Revisar este documento contra la implementación actual de Buddi (modelo de datos, importador CSV, cálculo de saldo, invitaciones y gastos compartidos).

**No modificar código todavía.** Primero identificar qué partes ya existen, dónde podría producirse la duplicación y qué cambio mínimo permitiría cumplir las reglas de aceptación, especialmente la invariancia del saldo final al vincular el historial compartido.
