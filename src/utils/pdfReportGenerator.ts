import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatMinutesAsHoursPT, MonthlyReportData } from './monthlyReport';

function formatEurPlain(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} EUR`;
}

function sanitizePdfText(value: string): string {
  // Garante compatibilidade estrita com fonte WinAnsi/Helvetica sem caracteres fora de Latin-1
  return value.replace(/\u2014|\u2013/g, '-').replace(/\u20AC/g, 'EUR');
}

export interface GeneratedPdfResult {
  blob: Blob;
  blobUrl: string;
  filename: string;
}

export function generateMonthlyReportPdf(
  reportTitle: string,
  data: MonthlyReportData
): GeneratedPdfResult {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // Cabeçalho institucional
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 32, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('PONTO DIGITAL', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(sanitizePdfText(reportTitle), 14, 20);

  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    sanitizePdfText(`Emitido em ${data.generatedAtPT} (Europe/Lisbon)`),
    14,
    26.5
  );

  // Metadados da empresa e valores por hora
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(data.companyName), 14, 41);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    sanitizePdfText(
      `NIF: ${data.companyNif}   |   Periodo: ${data.periodLabel}   |   Valor hora normal: ${formatEurPlain(data.normalHourlyRateEur)}/h   |   Valor hora extra: ${formatEurPlain(data.overtimeHourlyRateEur)}/h`
    ),
    14,
    47
  );

  // Cartões de resumo
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 52, 58, 18, 2, 2, 'FD');
  doc.roundedRect(76, 52, 58, 18, 2, 2, 'FD');
  doc.roundedRect(138, 52, 58, 18, 2, 2, 'FD');

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('HORAS NORMAIS', 18, 58);
  doc.text('HORAS EXTRAS', 80, 58);
  doc.text('TOTAL APURADO (EUR)', 142, 58);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${formatMinutesAsHoursPT(data.totalNormalMinutes)} (${formatEurPlain(data.totalNormalPayEur)})`,
    18,
    65
  );
  doc.text(
    `${formatMinutesAsHoursPT(data.totalOvertimeMinutes)} (${formatEurPlain(data.totalOvertimePayEur)})`,
    80,
    65
  );
  doc.setTextColor(5, 150, 105);
  doc.text(formatEurPlain(data.totalPayEur), 142, 65);

  let nextY = 78;

  // Tabela 1: Resumo por funcionário
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Resumo por colaborador', 14, nextY);

  if (data.employeeSummaries.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(`Sem marcacoes de ponto registadas para o periodo ${data.periodLabel}.`),
      14,
      nextY + 7
    );
  } else {
    autoTable(doc, {
      startY: nextY + 3,
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontSize: 8,
        fontStyle: 'bold',
      },
      bodyStyles: {
        fontSize: 8,
        textColor: [30, 41, 59],
      },
      head: [
        [
          'Colaborador',
          'Obra / Local',
          'Dias',
          'H. Normais',
          'H. Extras',
          'Val. Normal',
          'Val. Extra',
          'Total',
        ],
      ],
      body: data.employeeSummaries.map((item) => [
        sanitizePdfText(item.employeeName),
        sanitizePdfText(item.workplaceName),
        String(item.daysWorked),
        formatMinutesAsHoursPT(item.normalMinutes),
        formatMinutesAsHoursPT(item.overtimeMinutes),
        formatEurPlain(item.normalPayEur),
        formatEurPlain(item.overtimePayEur),
        formatEurPlain(item.totalPayEur),
      ]),
      foot: [
        [
          'TOTAIS DO PERIODO',
          '',
          String(data.totalDaysCount),
          formatMinutesAsHoursPT(data.totalNormalMinutes),
          formatMinutesAsHoursPT(data.totalOvertimeMinutes),
          formatEurPlain(data.totalNormalPayEur),
          formatEurPlain(data.totalOvertimePayEur),
          formatEurPlain(data.totalPayEur),
        ],
      ],
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 8,
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    nextY = (finalY ?? nextY + 25) + 10;

    // Tabela 2: Detalhe diário das marcações
    if (data.dailyBreakdowns.length > 0) {
      if (nextY > 250) {
        doc.addPage();
        nextY = 18;
      }

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Detalhe diario de marcacoes (E = Entrada | IP/FP = Pausa | S = Saida)', 14, nextY);

      autoTable(doc, {
        startY: nextY + 3,
        theme: 'striped',
        headStyles: {
          fillColor: [51, 65, 85],
          textColor: [255, 255, 255],
          fontSize: 7.5,
        },
        bodyStyles: {
          fontSize: 7.5,
          textColor: [30, 41, 59],
        },
        head: [['Data', 'Colaborador', 'Marcacoes', 'Normais', 'Extras', 'Subtotal']],
        body: data.dailyBreakdowns.map((day) => [
          day.dateDisplayPT,
          sanitizePdfText(day.employeeName),
          sanitizePdfText(
            day.incompleteShift ? `${day.punchesSummary} (turno em aberto)` : day.punchesSummary
          ),
          formatMinutesAsHoursPT(day.normalMinutes),
          formatMinutesAsHoursPT(day.overtimeMinutes),
          formatEurPlain(day.totalPayEur),
        ]),
      });
    }
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const safePeriod = data.periodLabel.replace('/', '-');
  const safeCompany = data.companyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `ponto-digital-${safeCompany || 'empresa'}-${safePeriod}.pdf`;

  return { blob, blobUrl, filename };
}
