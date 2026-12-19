/**
 * Spici AI — Client-Side HTML5 Canvas Visual Share Card Generator (1080x1350, 4:5)
 * Works in both Browser (window.SpiciShareCard) and Node.js (module.exports) for testing.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.SpiciShareCard = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const EVIDENCE_META = {
    SUPPORTED: { key: 'SUPPORTED', label: 'Scientifically Supported', color: '#10B981' },
    PARTIAL: { key: 'PARTIAL', label: 'Partially Supported', color: '#F59E0B' },
    PHILOSOPHICAL: { key: 'PHILOSOPHICAL', label: 'Philosophical & Traditional', color: '#8B5CF6' },
    UNSUPPORTED: { key: 'UNSUPPORTED', label: 'No Scientific Evidence', color: '#F43F5E' }
  };

  function cleanCardProse(str) {
    return String(str || '')
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]/gi, '')
      .replace(/\[(?:source|cite|ref|reference|link|\d+)\]\([^)]+\)/gi, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/^\s*[-*•]\s+/gm, '• ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function matchHeadingLine(rawLine) {
    const line = String(rawLine || '').trim();
    if (!line) return null;
    let label = '';
    const md = line.match(/^#{1,6}\s+(.+?)\s*:?\s*$/);
    const bold = line.match(/^\*\*([^*\n]+)\*\*\s*:?\s*$/);
    if (md) label = md[1].replace(/\*\*/g, '').trim();
    else if (bold) label = bold[1].trim();
    else return null;

    const norm = label.toLowerCase().replace(/\s+/g, ' ');
    if (norm === 'direct answer') return { slot: 'direct', title: '' };
    if (
      norm === 'ancient insight' ||
      norm === 'ancient & textual insight' ||
      norm === 'ancient knowledge & evidence' ||
      norm === 'ప్రాచీన జ్ఞానం' ||
      norm === 'ప్రాచీన జ్ఞానం & ఆధారాలు' ||
      norm === 'प्राचीन ज्ञान और प्रमाण'
    ) {
      return { slot: 'ancient', title: label };
    }
    if (
      norm === 'modern science' ||
      norm === 'historical & archaeological evidence' ||
      norm === 'modern science & historical evidence' ||
      norm === 'ఆధునిక విజ్ఞానం & చారిత్రక ఆధారాలు' ||
      norm === 'आधुनिक विज्ञान और ऐतिहासिक प्रमाण'
    ) {
      return { slot: 'science', title: label };
    }
    if (
      norm === 'critical validation' ||
      norm === 'evidence analysis & comparison' ||
      norm === 'ఆధారాల విశ్లేషణ & పోలిక' ||
      norm === 'प्रमाण विश्लेषण और तुलना'
    ) {
      return { slot: 'validation', title: label };
    }
    if (norm === 'key breakdown') return { slot: 'breakdown', title: label };
    if (norm === 'references' || norm === 'ఆధారాలు' || norm === 'संदर्भ') {
      return { slot: 'references', title: label };
    }
    return null;
  }

  function extractSpiciShareCardData(botText = '', userQuestion = '') {
    const raw = String(botText || '').replace(/\r\n/g, '\n');
    const evMatch = raw.match(/\[\[\s*EVIDENCE\s*:\s*(SUPPORTED|PARTIAL|PHILOSOPHICAL|UNSUPPORTED)\s*\]\]/i);
    const evidence = evMatch ? (EVIDENCE_META[String(evMatch[1] || '').toUpperCase()] || null) : null;

    const stripped = raw
      .replace(/\[\[\s*EVIDENCE\s*:[^\]]*\]\]\s*/gi, '')
      .replace(/\[\[\s*FOLLOWUPS\s*:[\s\S]*?\]\]\s*/gi, '');

    const buckets = {
      direct: [],
      ancient: [],
      science: [],
      validation: [],
      breakdown: []
    };
    const titles = {
      ancient: 'Ancient Insight',
      science: 'Modern Science',
      validation: 'Critical Validation',
      breakdown: 'Key Breakdown'
    };

    let activeSlot = 'direct';
    for (const rawLine of stripped.split('\n')) {
      const heading = matchHeadingLine(rawLine);
      if (heading) {
        activeSlot = heading.slot;
        if (heading.title && titles[heading.slot] !== undefined) {
          titles[heading.slot] = heading.title;
        }
      } else if (activeSlot !== 'references' && buckets[activeSlot]) {
        buckets[activeSlot].push(rawLine);
      }
    }

    let directAnswer = cleanCardProse(buckets.direct.join('\n'));
    directAnswer = directAnswer.replace(/^Namaste(?:\s*🙏)?[\s,!.:-]*(?:\n+)?/i, '').trim();

    const cleanQuestion = cleanCardProse(String(userQuestion || '').replace(/@spici\b/gi, ''))
      .replace(/\n+/g, ' ')
      .trim();

    return {
      question: cleanQuestion.length > 160 ? `${cleanQuestion.slice(0, 157).trim()}…` : cleanQuestion,
      evidence,
      directAnswer,
      ancientTitle: titles.ancient,
      ancientText: cleanCardProse(buckets.ancient.join('\n')),
      scienceTitle: titles.science,
      scienceText: cleanCardProse(buckets.science.join('\n')),
      validationTitle: titles.validation,
      validationText: cleanCardProse(buckets.validation.join('\n')),
      breakdownTitle: titles.breakdown,
      breakdownText: cleanCardProse(buckets.breakdown.join('\n'))
    };
  }

  function wrapCanvasLines(ctx, text, maxWidth, maxLines) {
    const clean = String(text || '').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const words = clean.split(' ');
    const lines = [];
    let current = '';

    const pushTruncated = (lineStr) => {
      let s = lineStr;
      while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
        s = Array.from(s).slice(0, -1).join('');
      }
      lines.push(`${s.trim()}…`);
    };

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const testLine = current ? `${current} ${word}` : word;
      if (ctx.measureText(testLine).width <= maxWidth) {
        current = testLine;
        continue;
      }
      if (current) {
        if (lines.length + 1 >= maxLines) {
          pushTruncated(current);
          return lines;
        }
        lines.push(current);
        current = '';
      }
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        // Break overly long token safely by Unicode code points
        let chunk = '';
        for (const ch of Array.from(word)) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (lines.length + 1 >= maxLines) {
              pushTruncated(chunk);
              return lines;
            }
            lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      }
    }
    if (current) {
      if (lines.length >= maxLines) {
        pushTruncated(lines.pop() || current);
      } else {
        lines.push(current);
      }
    }
    return lines;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function renderSpiciShareCardToCanvas(canvas, cardData, { theme = 'dark' } = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const isDark = theme !== 'light';
    const fontFamily = '"Inter", "Noto Sans Telugu", "Noto Sans Devanagari", system-ui, -apple-system, sans-serif';
    const serifFamily = 'Georgia, "Playfair Display", serif';

    const palette = isDark
      ? {
          bgTop: '#0B0E17',
          bgMid: '#13182A',
          bgBot: '#0B1120',
          border: 'rgba(255, 255, 255, 0.12)',
          textPrimary: '#F8FAFC',
          textSecondary: '#CBD5E1',
          textMuted: '#94A3B8',
          quoteBg: 'rgba(255, 255, 255, 0.045)',
          quoteBar: '#38BDF8',
          ancientBg: 'rgba(245, 158, 11, 0.10)',
          scienceBg: 'rgba(14, 165, 233, 0.10)',
          validationBg: 'rgba(99, 102, 241, 0.13)',
          breakdownBg: 'rgba(148, 163, 184, 0.10)',
          badgeBg: 'rgba(255, 255, 255, 0.07)'
        }
      : {
          bgTop: '#FDFBF7',
          bgMid: '#FFFFFF',
          bgBot: '#F5F7FA',
          border: 'rgba(15, 23, 42, 0.11)',
          textPrimary: '#0F172A',
          textSecondary: '#334155',
          textMuted: '#64748B',
          quoteBg: 'rgba(15, 23, 42, 0.035)',
          quoteBar: '#0284C7',
          ancientBg: 'rgba(245, 158, 11, 0.08)',
          scienceBg: 'rgba(14, 165, 233, 0.08)',
          validationBg: 'rgba(99, 102, 241, 0.08)',
          breakdownBg: 'rgba(100, 116, 139, 0.07)',
          badgeBg: 'rgba(15, 23, 42, 0.05)'
        };

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, palette.bgTop);
    bgGrad.addColorStop(0.5, palette.bgMid);
    bgGrad.addColorStop(1, palette.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle ambient glows
    const glow1 = ctx.createRadialGradient(140, 120, 10, 140, 120, 420);
    glow1.addColorStop(0, isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.08)');
    glow1.addColorStop(1, 'transparent');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(940, 200, 10, 940, 200, 440);
    glow2.addColorStop(0, isDark ? 'rgba(14, 165, 233, 0.13)' : 'rgba(14, 165, 233, 0.07)');
    glow2.addColorStop(1, 'transparent');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    const padX = 72;
    const contentW = W - padX * 2;
    let y = 74;

    // Top bar: Spici logo mark (S/. Spici AI)
    drawRoundedRect(ctx, padX, y, 56, 56, 14);
    ctx.fillStyle = isDark ? '#FFFFFF' : '#0F172A';
    ctx.fill();

    ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
    ctx.font = `800 32px ${serifFamily}`;
    ctx.textBaseline = 'middle';
    ctx.fillText('S', padX + 10, y + 30);

    const slashGrad = ctx.createLinearGradient(padX + 28, y + 44, padX + 43, y + 12);
    slashGrad.addColorStop(0, '#D97706');
    slashGrad.addColorStop(0.55, '#0284C7');
    slashGrad.addColorStop(1, '#7C3AED');
    ctx.strokeStyle = slashGrad;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(padX + 30, y + 43);
    ctx.lineTo(padX + 43, y + 13);
    ctx.stroke();

    ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(padX + 46, y + 40, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 28px ${fontFamily}`;
    ctx.fillText('Spici AI', padX + 74, y + 29);

    // Top-right Evidence Meter Pill Badge
    if (cardData.evidence) {
      ctx.font = `700 20px ${fontFamily}`;
      const badgeText = cardData.evidence.label;
      const badgeTextW = ctx.measureText(badgeText).width;
      const badgeW = badgeTextW + 58;
      const badgeH = 42;
      const badgeX = W - padX - badgeW;
      const badgeY = y + 7;

      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 21);
      ctx.fillStyle = palette.badgeBg;
      ctx.fill();
      ctx.strokeStyle = cardData.evidence.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = cardData.evidence.color;
      ctx.beginPath();
      ctx.arc(badgeX + 22, badgeY + badgeH / 2, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.textPrimary;
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, badgeX + 38, badgeY + badgeH / 2 + 1);
    }

    y += 96;
    ctx.textBaseline = 'top';

    // User Question quote block
    if (cardData.question) {
      ctx.font = `700 30px ${fontFamily}`;
      const qLines = wrapCanvasLines(ctx, `“${cardData.question}”`, contentW - 44, 3);
      const qBoxH = qLines.length * 40 + 32;
      drawRoundedRect(ctx, padX, y, contentW, qBoxH, 18);
      ctx.fillStyle = palette.quoteBg;
      ctx.fill();

      drawRoundedRect(ctx, padX, y, 6, qBoxH, 3);
      ctx.fillStyle = palette.quoteBar;
      ctx.fill();

      ctx.fillStyle = palette.textPrimary;
      qLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX + 26, y + 16 + idx * 40);
      });
      y += qBoxH + 30;
    }

    // Opening Direct Answer prose
    const hasCards = Boolean(cardData.ancientText || cardData.scienceText || cardData.breakdownText);
    if (cardData.directAnswer) {
      ctx.font = `500 26px ${fontFamily}`;
      const ansLines = wrapCanvasLines(ctx, cardData.directAnswer, contentW, hasCards ? 6 : 12);
      ctx.fillStyle = palette.textSecondary;
      ansLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX, y + idx * 38);
      });
      y += ansLines.length * 38 + 28;
    }

    const footerY = H - 104;
    const drawHighlightBox = (title, body, accentColor, bgColor, maxLines) => {
      if (!body || y + 120 > footerY) return;
      ctx.font = `500 22px ${fontFamily}`;
      const bodyLines = wrapCanvasLines(ctx, body, contentW - 44, maxLines);
      if (!bodyLines.length) return;
      const boxH = 54 + bodyLines.length * 32 + 16;
      if (y + boxH > footerY - 12) return;

      drawRoundedRect(ctx, padX, y, contentW, boxH, 18);
      ctx.fillStyle = bgColor;
      ctx.fill();

      drawRoundedRect(ctx, padX, y, 6, boxH, 3);
      ctx.fillStyle = accentColor;
      ctx.fill();

      ctx.fillStyle = accentColor;
      ctx.font = `700 18px ${fontFamily}`;
      ctx.fillText(String(title || '').toUpperCase(), padX + 26, y + 18);

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 22px ${fontFamily}`;
      bodyLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX + 26, y + 48 + idx * 32);
      });
      y += boxH + 18;
    };

    if (cardData.ancientText) {
      drawHighlightBox(cardData.ancientTitle || 'Ancient Insight', cardData.ancientText, '#F59E0B', palette.ancientBg, 4);
    }
    if (cardData.scienceText) {
      drawHighlightBox(cardData.scienceTitle || 'Modern Science', cardData.scienceText, '#0EA5E9', palette.scienceBg, 4);
    }
    if (!cardData.ancientText && !cardData.scienceText && cardData.breakdownText) {
      drawHighlightBox(cardData.breakdownTitle || 'Key Breakdown', cardData.breakdownText, '#64748B', palette.breakdownBg, 5);
    }
    if (cardData.validationText) {
      drawHighlightBox(cardData.validationTitle || 'Critical Validation', cardData.validationText, '#6366F1', palette.validationBg, 2);
    }

    // Footer divider & branding
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, footerY);
    ctx.lineTo(W - padX, footerY);
    ctx.stroke();

    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 22px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.fillText('Spirituality & Science · spicirnd.com', padX, footerY + 46);

    return canvas;
  }

  return {
    EVIDENCE_META,
    cleanCardProse,
    extractSpiciShareCardData,
    renderSpiciShareCardToCanvas
  };
});
