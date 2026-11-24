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

  // Cabeçalho institucional LT7 Ponto Digital
  doc.setFillColor(4, 24, 69);
  doc.rect(0, 0, 210, 32, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('LT7 PONTO DIGITAL', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(sanitizePdfText(reportTitle), 14, 20);

  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const validationTag = data.validation?.validatedByServer
    ? 'Validado no servidor (registos imutaveis)'
    : 'Apuramento Europe/Lisbon';
  doc.text(
    sanitizePdfText(`Emitido em ${data.generatedAtPT} (Europe/Lisbon)  |  ${validationTag}`),
    14,
    26.5
  );

  // Metadados da empresa e valores por hora
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(data.companyName), 14, 41);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    sanitizePdfText(
      `NIF: ${data.companyNif || '-'}  |  Periodo: ${data.periodLabel}  |  Base empresa: ${formatEurPlain(data.normalHourlyRateEur)}/h normal, ${formatEurPlain(data.overtimeHourlyRateEur)}/h extra`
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
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${formatMinutesAsHoursPT(data.totalNormalMinutes)} (${formatEurPlain(data.totalNormalPayEur)})`,
    18,
    64.5
  );
  doc.text(
    `${formatMinutesAsHoursPT(data.totalOvertimeMinutes)} (${formatEurPlain(data.totalOvertimePayEur)})`,
    80,
    64.5
  );
  doc.setTextColor(5, 150, 105);
  doc.text(
    `${formatEurPlain(data.totalPayEur)} (${formatMinutesAsHoursPT(data.totalWorkedMinutes)})`,
    142,
    64.5
  );

  let nextY = 78;

  // Tabela 1: Resumo por funcionário
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Resumo mensal por colaborador', 14, nextY);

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
        fontSize: 7.2,
        fontStyle: 'bold',
      },
      bodyStyles: {
        fontSize: 7.2,
        textColor: [30, 41, 59],
      },
      head: [
        [
          'Colaborador',
          'Obra / Local',
          'Dias',
          'Transf.',
          'H. Normais',
          'H. Extras',
          'Total Trab.',
          'Total EUR',
        ],
      ],
      body: data.employeeSummaries.map((item) => [
        sanitizePdfText(item.employeeName),
        sanitizePdfText(item.workplaceName),
        String(item.daysWorked),
        String(item.transfersCount ?? 0),
        formatMinutesAsHoursPT(item.normalMinutes),
        formatMinutesAsHoursPT(item.overtimeMinutes),
        formatMinutesAsHoursPT(item.totalMinutes),
        formatEurPlain(item.totalPayEur),
      ]),
      foot: [
        [
          'TOTAIS DO PERIODO',
          '',
          String(data.totalDaysCount),
          String(data.totalTransfersCount ?? 0),
          formatMinutesAsHoursPT(data.totalNormalMinutes),
          formatMinutesAsHoursPT(data.totalOvertimeMinutes),
          formatMinutesAsHoursPT(data.totalWorkedMinutes),
          formatEurPlain(data.totalPayEur),
        ],
      ],
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 7.2,
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    nextY = (finalY ?? nextY + 25) + 10;

    // Tabela 2: Resumo por Obra / Local
    if (data.workplaceSummaries && data.workplaceSummaries.length > 0) {
      if (nextY > 245) {
        doc.addPage();
        nextY = 18;
      }

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Resumo mensal por obra / local', 14, nextY);

      autoTable(doc, {
        startY: nextY + 3,
        theme: 'grid',
        headStyles: {
          fillColor: [30, 64, 175],
          textColor: [255, 255, 255],
          fontSize: 7.2,
          fontStyle: 'bold',
        },
        bodyStyles: {
          fontSize: 7.2,
          textColor: [30, 41, 59],
        },
        head: [
          [
            'Obra / Local',
            'Colab.',
            'Segmentos',
            'Transf. Entrada',
            'H. Normais',
            'H. Extras',
            'Total Trab.',
            'Valor EUR',
          ],
        ],
        body: data.workplaceSummaries.map((wp) => [
          sanitizePdfText(wp.workplaceName),
          String(wp.employeesCount),
          String(wp.segmentsCount),
          String(wp.transfersInCount),
          formatMinutesAsHoursPT(wp.normalMinutes),
          formatMinutesAsHoursPT(wp.overtimeMinutes),
          formatMinutesAsHoursPT(wp.totalMinutes),
          formatEurPlain(wp.totalPayEur),
        ]),
      });

      const afterWpY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
        ?.finalY;
      nextY = (afterWpY ?? nextY + 20) + 10;
    }

    // Tabela 3: Detalhe diário das marcações
    if (data.dailyBreakdowns.length > 0) {
      if (nextY > 245) {
        doc.addPage();
        nextY = 18;
      }

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(
        'Detalhe diario (E = Entrada | IP/FP = Pausa | T = Transferencia | S = Saida)',
        14,
        nextY
      );

      autoTable(doc, {
        startY: nextY + 3,
        theme: 'striped',
        headStyles: {
          fillColor: [51, 65, 85],
          textColor: [255, 255, 255],
          fontSize: 7.0,
        },
        bodyStyles: {
          fontSize: 7.0,
          textColor: [30, 41, 59],
        },
        head: [
          ['Data', 'Colaborador', 'Obra(s)', 'Marcacoes', 'Normais', 'Extras', 'Total', 'Valor'],
        ],
        body: data.dailyBreakdowns.map((day) => [
          `${day.dateDisplayPT} (${day.weekdayCode})`,
          sanitizePdfText(day.employeeName),
          sanitizePdfText(day.workplacesLabel || '-'),
          sanitizePdfText(
            day.incompleteShift ? `${day.punchesSummary} (turno em aberto)` : day.punchesSummary
          ),
          formatMinutesAsHoursPT(day.normalMinutes),
          formatMinutesAsHoursPT(day.overtimeMinutes),
          formatMinutesAsHoursPT(day.totalMinutes),
          formatEurPlain(day.totalPayEur),
        ]),
      });

      const afterDailyY =
        (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        nextY + 20;
      if (afterDailyY < 275) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        const hashNote = data.validation?.calculationHash
          ? `Registos analisados: ${data.validation.totalEntriesCount} | Verificados SHA-256: ${data.validation.verifiedEntriesCount} | Hash: ${data.validation.calculationHash.slice(0, 20)}...`
          : 'Apuramento calculado com preservacao de valores historicos por data de vigencia.';
        doc.text(sanitizePdfText(hashNote), 14, afterDailyY + 7);
      }
    }
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const safePeriod = data.periodLabel.replace('/', '-');
  const safeCompany = data.companyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `lt7-ponto-digital-${safeCompany || 'empresa'}-${safePeriod}.pdf`;

  return { blob, blobUrl, filename };
}
