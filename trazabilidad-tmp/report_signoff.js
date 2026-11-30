export const tmpLabAddress = 'Calle Real 123 · 28981 Parla (Madrid)';

export const reportSignoffStyles = `
.document-signoff{break-inside:avoid}
.document-signoff .signoff-fields{display:grid;grid-template-columns:2fr 1fr;gap:6px 12px}
.document-signoff label{display:flex;flex-direction:column;gap:3px;font-weight:bold}
.document-signoff label:last-child{grid-column:1/-1}
.document-signoff input{width:100%;min-height:22px;border:0;border-bottom:1px solid #8ba1b4;background:transparent;color:inherit;font:inherit;font-weight:normal}
.document-signoff .signoff-help{font-size:.9em;margin:4px 0;color:#405b72}
@media print{.document-signoff .signoff-help{display:none}.document-signoff input::placeholder{color:transparent}}
`;

export const reportSignoffFields = `
<p class="signoff-help">Completa estos campos antes de imprimir o guardar como PDF.</p>
<div class="signoff-fields">
  <label>Autorizado por<input type="text" maxlength="90" autocomplete="off"></label>
  <label>Fecha de emisión<input type="text" maxlength="10" placeholder="DD/MM/AAAA" autocomplete="off"></label>
  <label>Referencia de autorización o firma<input type="text" maxlength="100" autocomplete="off"></label>
</div>`;
