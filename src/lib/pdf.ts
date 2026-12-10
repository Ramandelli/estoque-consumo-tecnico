import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateTime, formatDate } from './date';

interface PDFParams {
  title: string;
  periodoLabel: string;
  usuario: string;
  columns: string[];
  rows: (string | number)[][];
  fileName?: string;
}

export function generateReportPDF({ title, periodoLabel, usuario, columns, rows, fileName }: PDFParams) {
  const doc = new jsPDF({ orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const now = new Date();
  const dateStr = formatDateTime(now.toISOString());

  // Header bar
  doc.setFillColor(30, 41, 59); // slate-800
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 13);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text('Sistema de Controle de Estoque de Consumo', 14, 20);
  doc.text(`Gerado em: ${dateStr}`, pageWidth - 14, 13, { align: 'right' });
  doc.text(`Usuário: ${usuario}`, pageWidth - 14, 20, { align: 'right' });

  // Period info
  doc.setTextColor(60, 60, 60);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(`Período: ${periodoLabel}`, 14, 38);

  // Table
  autoTable(doc, {
    head: [columns],
    body: rows.map((r) => r.map((c) => String(c))),
    startY: 42,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [40, 40, 40] },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    margin: { top: 42, left: 14, right: 14 },
  });

  // Page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      `Página ${i} de ${pageCount}`,
      pageWidth - 14,
      doc.internal.pageSize.getHeight() - 8,
      { align: 'right' }
    );
  }

  const name = fileName ?? `relatorio_estoque_${formatDate(now.toISOString()).replace(/\//g, '-')}.pdf`;
  doc.save(name);
}
