/**
 * Remesas SEPA de transferencias (#56): fichero pain.001.001.03 (ISO 20022) para subir a la banca online y
 * pagar de una vez los cobros de los creadores. Sin dependencias de servidor (lo prueba vitest).
 */

/** IBAN sin espacios y en mayúsculas. */
export const normalizeIban = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/** Valida el IBAN: formato y dígitos de control (módulo 97). */
export function isValidIban(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

/** IBAN con espacios cada 4 caracteres, para mostrarlo. */
export const formatIban = (iban: string) => normalizeIban(iban).replace(/(.{4})/g, "$1 ").trim();

/** Texto en el juego de caracteres SEPA (latino básico): sin acentos, sin símbolos raros, recortado. */
export function sepaText(s: string, max: number): string {
  const clean = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ñ/g, "n")
    .replace(/Ñ/g, "N")
    .replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, max) || "-";
}

/** Identificador SEPA (MsgId, PmtInfId, EndToEndId): máx. 35, solo caracteres seguros. */
export const sepaId = (s: string) => s.replace(/[^A-Za-z0-9\-]/g, "").slice(0, 35) || "ID";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const amount = (cents: number) => (cents / 100).toFixed(2);

export interface SepaDebtor {
  name: string;
  iban: string;
  bic?: string | null;
  /** Identificación del ordenante (p. ej. NIF + sufijo que dé el banco). Opcional. */
  initiatingPartyId?: string | null;
}

export interface SepaTransfer {
  endToEndId: string;
  amountCents: number;
  creditorName: string;
  creditorIban: string;
  creditorBic?: string | null;
  remittance: string;
}

export interface Pain001Input {
  messageId: string;
  createdAt: Date;
  /** Fecha de ejecución AAAA-MM-DD. */
  executionDate: string;
  debtor: SepaDebtor;
  transfers: SepaTransfer[];
}

/** Genera el XML pain.001.001.03. Lanza un error legible si algún IBAN o importe no es válido. */
export function buildPain001(input: Pain001Input): string {
  if (!input.transfers.length) throw new Error("La remesa no tiene ningún pago.");
  if (!isValidIban(input.debtor.iban)) throw new Error("El IBAN de la cuenta de Viralizamos no es válido (SEPA_DEBTOR_IBAN).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.executionDate)) throw new Error("Fecha de ejecución no válida.");
  for (const t of input.transfers) {
    if (!Number.isInteger(t.amountCents) || t.amountCents <= 0) throw new Error(`Importe no válido en ${t.creditorName}.`);
    if (!isValidIban(t.creditorIban)) throw new Error(`El IBAN de ${t.creditorName} no es válido.`);
  }
  const total = input.transfers.reduce((a, t) => a + t.amountCents, 0);
  const n = input.transfers.length;
  const created = input.createdAt.toISOString().replace(/\.\d{3}Z$/, "");
  const agent = (bic?: string | null) => (bic && /^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic.trim().toUpperCase()) ? `<FinInstnId><BIC>${bic.trim().toUpperCase()}</BIC></FinInstnId>` : "<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>");
  const initId = input.debtor.initiatingPartyId?.trim() ? `<Id><OrgId><Othr><Id>${xml(sepaText(input.debtor.initiatingPartyId, 35))}</Id></Othr></OrgId></Id>` : "";

  const txs = input.transfers
    .map(
      (t) =>
        `<CdtTrfTxInf><PmtId><EndToEndId>${sepaId(t.endToEndId)}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${amount(t.amountCents)}</InstdAmt></Amt>` +
        (t.creditorBic ? `<CdtrAgt>${agent(t.creditorBic)}</CdtrAgt>` : "") +
        `<Cdtr><Nm>${xml(sepaText(t.creditorName, 70))}</Nm></Cdtr><CdtrAcct><Id><IBAN>${normalizeIban(t.creditorIban)}</IBAN></Id></CdtrAcct>` +
        `<RmtInf><Ustrd>${xml(sepaText(t.remittance, 140))}</Ustrd></RmtInf></CdtTrfTxInf>`,
    )
    .join("\n      ");

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr><MsgId>${sepaId(input.messageId)}</MsgId><CreDtTm>${created}</CreDtTm><NbOfTxs>${n}</NbOfTxs><CtrlSum>${amount(total)}</CtrlSum><InitgPty><Nm>${xml(sepaText(input.debtor.name, 70))}</Nm>${initId}</InitgPty></GrpHdr>
    <PmtInf>
      <PmtInfId>${sepaId(input.messageId)}</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg><NbOfTxs>${n}</NbOfTxs><CtrlSum>${amount(total)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
      <ReqdExctnDt>${input.executionDate}</ReqdExctnDt>
      <Dbtr><Nm>${xml(sepaText(input.debtor.name, 70))}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${normalizeIban(input.debtor.iban)}</IBAN></Id><Ccy>EUR</Ccy></DbtrAcct>
      <DbtrAgt>${agent(input.debtor.bic)}</DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      ${txs}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
}

/** Cuenta de Viralizamos desde la que se pagan las remesas (variables SEPA_*). Null si falta algo. */
export function sepaDebtorFromEnv(env: Record<string, string | undefined> = process.env): SepaDebtor | null {
  const name = env.SEPA_DEBTOR_NAME?.trim();
  const iban = env.SEPA_DEBTOR_IBAN?.trim();
  if (!name || !iban) return null;
  return { name, iban: normalizeIban(iban), bic: env.SEPA_DEBTOR_BIC?.trim() || null, initiatingPartyId: env.SEPA_INITIATING_PARTY_ID?.trim() || null };
}
