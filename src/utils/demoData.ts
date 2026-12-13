import * as XLSX from 'xlsx';
import { parseBomArrayBuffer } from './bomParser';
import type { ParsedBom } from '../types/bom';

/**
 * Generates a realistic synthetic Inventor BOM (Förderband / Maschinenbau)
 * so users on GitHub Pages can explore all features immediately without uploading a file.
 */
export function createDemoBom(): { bom: ParsedBom; rawBuffer: ArrayBuffer } {
  const rows: (string | number)[][] = [
    ['Objekt', 'Bauteilnummer', 'ANZAHL', '', 'ROT_BEZEICHNUNG1', 'ROT_BEZEICHNUNG2', 'ROT_BESCHREIBUNG'],
    ['1', '50100', 1, '', 'Spannstation mont', 'FB-USS-1200', '1650×1850×1120'],
    ['1.1', '50110', 2, '', 'Seitenwand mont', '1620×400×1100', 'Spannstation'],
    ['1.1.1', '50111', 1, '', 'Seitenwand kpl', '1580×380×1100', 'Schweißbaugruppe'],
    ['1.1.1.1', 'DOC900101', 1, '', 'Blech', '8×1580×1100', 'S235JR'],
    ['1.1.1.2', 'DOC900102', 2, '', 'Versteifungsrippe', '10×180×360', 'S235JR'],
    ['1.1.2', '50120', 1, '', 'Spannplatte mont', '680×180×150', 'Spannstation'],
    ['1.1.2.1', '75501', 1, '', 'Flanschlager', 'Welle ø60', 'UCF 212'],
    ['1.1.2.2', '13643', 8, '', 'U-Scheibe', 'M16 ø17/30×3', 'St feuervzi ISO 7089'],
    ['1.1.2.3', '56748', 4, '', '6kt-Schraube', 'M16×50', 'St feuervzi ISO 4017-8.8'],
    ['1.1.2.4', '50125', 1, '', 'Spannspindel', 'Tr36×6 L=550', 'Edelstahl 1.4301'],
    ['1.1.3', '50130', 2, '', 'Führungsschiene', '620×50×40', 'Spannstation'],
    ['1.2', '50140', 1, '', 'Umlenktrommel mont', 'ø400×1250', 'Gummiert 10mm'],
    ['1.2.1', '75510', 2, '', 'Spannsatz', 'ø60×90', 'Ringfeder RfN 7012'],
    ['1.2.2', '50141', 1, '', 'Trommelwelle', 'ø65×1650', '42CrMo4'],
    ['2', '50200', 3, '', 'Bandelement mont', 'FB-BE-1200-2200', 'Zwischenstück'],
    ['2.1', '50210', 2, '', 'Seitenholm kpl', '2200×280×120', 'Schweißbaugruppe'],
    ['2.1.1', 'DOC900201', 1, '', 'U-Profil', 'U240 L=2200', 'S235JR'],
    ['2.1.2', 'DOC900202', 4, '', 'Kopfplatte', '12×120×260', 'S235JR'],
    ['2.2', '76110', 4, '', 'Tragrollenstation', '3-teilig 30°', 'Obertrum ø89'],
    ['2.2.1', '76111', 3, '', 'Tragrolle', 'ø89×430', 'Stahl verzinkt abgedichtet'],
    ['2.2.2', '56748', 4, '', '6kt-Schraube', 'M16×50', 'St feuervzi ISO 4017-8.8'],
    ['2.2.3', '13643', 8, '', 'U-Scheibe', 'M16 ø17/30×3', 'St feuervzi ISO 7089'],
    ['2.3', '76120', 2, '', 'Untertrumrolle', 'ø89×1300', 'Mit Stützringen'],
    ['3', '50300', 1, '', 'Antriebsstation mont', 'FB-AS-1200', '1850×2100×1450'],
    ['3.1', '78900', 1, '', 'Kegelstirnradgetriebemotor', '15 kW 400V 50Hz', 'SEW KA87 DRN160L4'],
    ['3.2', '75501', 2, '', 'Flanschlager', 'Welle ø60', 'UCF 212'],
    ['3.3', '75510', 2, '', 'Spannsatz', 'ø60×90', 'Ringfeder RfN 7012'],
    ['3.4', '50320', 1, '', 'Antriebstrommel mont', 'ø500×1250', 'Keramikbelag'],
    ['3.4.1', '50321', 1, '', 'Trommelkörper kpl', 'ø480×1250', 'Schweißbaugruppe'],
    ['3.4.1.1', 'DOC900301', 1, '', 'Rohr', 'ø480×16 L=1250', 'S355J2'],
    ['3.4.1.2', 'DOC900302', 2, '', 'Endscheibe', '25×ø448', 'S355J2'],
    ['3.5', '79100', 1, '', 'Drehzahlwächter', '24V DC Induktiv', 'IFM DI5001 inkl. Halter'],
    ['3.6', '79110', 2, '', 'Schieflaufschalter', 'IP67', 'Steute ZS 75'],
    ['4', '50400', 6, '', 'Abstützung mont', '300×240×1150', 'Stahlbau verzinkt'],
    ['4.1', '50401', 1, '', 'Stützenrahmen kpl', '300×240×1150', 'Schweißbaugruppe'],
    ['4.1.1', 'DOC900401', 2, '', 'Rechteckrohr', '100×60×5 L=1100', 'S235JR'],
    ['4.1.2', 'DOC900402', 2, '', 'Fußplatte', '15×220×220', 'S235JR'],
    ['4.2', '56748', 4, '', '6kt-Schraube', 'M16×50', 'St feuervzi ISO 4017-8.8'],
    ['4.3', '56616', 4, '', '6kt-Mutter', '0.8d M16', 'St feuervzi ISO 4032'],
    ['5', '79120', 2, '', 'Seilzugnotschalter', '2×Ö/2×S IP67', 'Steute ZS 75 S'],
    ['6', '76613', 6, '', 'Dichtmasse', '290ml -40°C...+90°C', 'MS-Polymer grau'],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stückliste');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return {
    bom: parseBomArrayBuffer(out, 'Demo-Förderband_FB1200_Stückliste.xlsx'),
    rawBuffer: out,
  };
}
