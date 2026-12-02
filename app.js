// 조선열전 모의주식 투자 게임 - 상태 관리, 매매 엔진 및 Chart.js 차트 로직

(function () {
  'use strict';

  const STOCK_IDS = ['HAN', 'JSE', 'YVD'];
  const STOCK_COLORS = {
    HAN: '#0f172a',
    JSE: '#d92d20',
    YVD: '#155eef'
  };

  let state = createInitialState();
  let charts = {
    price: null,
    dailyReturn: null,
    portfolio: null
  };

  function createInitialState() {
    return {
      day: 1,
      phase: 'NEWS', // 'NEWS' | 'TRADE' | 'CLOSE' | 'RESULT'
      cash: INITIAL_CASH,
      holdings: {
        HAN: { qty: 0, avgCost: 0 },
        JSE: { qty: 0, avgCost: 0 },
        YVD: { qty: 0, avgCost: 0 }
      },
      selectedStock: 'HAN',
      orderSide: 'BUY',
      chartMode: 'price', // 'price' | 'index'
      trades: [],
      assetHistory: [
        {
          day: 0,
          label: '기준일',
          totalAssets: INITIAL_CASH,
          returnPct: 0,
          prices: {
            HAN: STOCKS.HAN.basePrice,
            JSE: STOCKS.JSE.basePrice,
            YVD: STOCKS.YVD.basePrice
          }
        }
      ],
      completedDays: [],
      selectedHistoryDay: null,
      inspectingFromResult: false
    };
  }

  // Formatting helpers
  function fmtKRW(num) {
    return Math.round(num).toLocaleString('ko-KR') + '원';
  }

  function fmtSignedKRW(num) {
    const rounded = Math.round(num);
    if (rounded > 0) return '+' + rounded.toLocaleString('ko-KR') + '원';
    return rounded.toLocaleString('ko-KR') + '원';
  }

  function fmtPct(num) {
    const sign = num > 0 ? '+' : '';
    return sign + num.toFixed(2) + '%';
  }

  function fmtVolume(vol) {
    if (vol === 0) return '0주 (정지)';
    return (vol / 10000).toLocaleString('ko-KR') + '만 주';
  }

  function colorClass(num) {
    if (num > 0.0001) return 'up';
    if (num < -0.0001) return 'down';
    return 'flat';
  }

  // Price & status helpers
  function getDayData(dayNum) {
    return DAYS_DATA[dayNum - 1];
  }

  function getPrevClosePrice(stockId, dayNum) {
    if (dayNum <= 1) return STOCKS[stockId].basePrice;
    return DAYS_DATA[dayNum - 2].closePrices[stockId];
  }

  function getCurrentPrice(stockId) {
    if (state.phase === 'CLOSE' || state.phase === 'RESULT') {
      return getDayData(state.day).closePrices[stockId];
    }
    return getPrevClosePrice(stockId, state.day);
  }

  function getDisplayDelta(stockId) {
    const cur = getCurrentPrice(stockId);
    const prev =
      state.phase === 'CLOSE' || state.phase === 'RESULT'
        ? getPrevClosePrice(stockId, state.day)
        : state.day <= 1
        ? STOCKS[stockId].basePrice
        : getPrevClosePrice(stockId, state.day - 1);

    if (prev === 0) {
      return { diff: 0, pct: 0 };
    }
    const diff = cur - prev;
    const pct = (diff / prev) * 100;
    return { diff, pct };
  }

  function isHalted(stockId) {
    const d = getDayData(state.day);
    return Boolean(d.halted[stockId]);
  }

  function isDelisted(stockId) {
    const d = getDayData(state.day);
    return Boolean(d.delisted[stockId]) && (state.phase === 'CLOSE' || state.phase === 'RESULT');
  }

  function getDisplayVolume(stockId) {
    if (state.phase === 'CLOSE' || state.phase === 'RESULT') {
      return getDayData(state.day).volumes[stockId];
    }
    if (isHalted(stockId)) return 0;
    if (state.day <= 1) return STOCKS[stockId].baseVolume;
    return DAYS_DATA[state.day - 2].volumes[stockId];
  }

  function getPortfolioTotals() {
    let stockValue = 0;
    STOCK_IDS.forEach((id) => {
      stockValue += state.holdings[id].qty * getCurrentPrice(id);
    });
    const totalAssets = state.cash + stockValue;
    const profit = totalAssets - INITIAL_CASH;
    const returnPct = (profit / INITIAL_CASH) * 100;
    return { stockValue, totalAssets, profit, returnPct };
  }

  // DOM refs
  const els = {
    headerDayBadge: document.getElementById('header-day-badge'),
    headerEraBadge: document.getElementById('header-era-badge'),
    stepNews: document.getElementById('step-news'),
    stepTrade: document.getElementById('step-trade'),
    stepClose: document.getElementById('step-close'),
    btnOpenGuide: document.getElementById('btn-open-guide'),
    btnCloseGuide: document.getElementById('btn-close-guide'),
    btnResetGame: document.getElementById('btn-reset-game'),
    guideModal: document.getElementById('guide-modal'),

    summaryTotalAssets: document.getElementById('summary-total-assets'),
    summaryTotalReturn: document.getElementById('summary-total-return'),
    summaryCash: document.getElementById('summary-cash'),
    summaryStockValue: document.getElementById('summary-stock-value'),
    summaryMarketStatus: document.getElementById('summary-market-status'),

    mainWorkspace: document.getElementById('main-workspace'),
    newsPanel: document.getElementById('news-panel'),
    newsBadge: document.getElementById('news-badge'),
    newsHeadline: document.getElementById('news-headline'),
    newsFigures: document.getElementById('news-figures'),
    newsText: document.getElementById('news-text'),
    newsHintText: document.getElementById('news-hint-text'),
    newsFooter: document.getElementById('news-footer'),
    btnConfirmNews: document.getElementById('btn-confirm-news'),

    stockCards: document.getElementById('stock-cards'),
    orderPhaseBadge: document.getElementById('order-phase-badge'),
    orderLockNotice: document.getElementById('order-lock-notice'),
    orderFormWrap: document.getElementById('order-form-wrap'),
    orderStockTabs: document.getElementById('order-stock-tabs'),
    orderStockName: document.getElementById('order-stock-name'),
    orderStockOrigin: document.getElementById('order-stock-origin'),
    orderStockPrice: document.getElementById('order-stock-price'),
    orderStockChange: document.getElementById('order-stock-change'),
    orderHaltedAlert: document.getElementById('order-halted-alert'),
    btnSideBuy: document.getElementById('btn-side-buy'),
    btnSideSell: document.getElementById('btn-side-sell'),
    orderQtyInput: document.getElementById('order-qty-input'),
    orderPreviewAmount: document.getElementById('order-preview-amount'),
    orderAvailableLabel: document.getElementById('order-available-label'),
    orderAvailableValue: document.getElementById('order-available-value'),
    btnExecuteOrder: document.getElementById('btn-execute-order'),
    orderFeedback: document.getElementById('order-feedback'),
    btnCloseMarket: document.getElementById('btn-close-market'),

    holdingsTbody: document.getElementById('holdings-tbody'),
    tradeCountBadge: document.getElementById('trade-count-badge'),
    tradeLogList: document.getElementById('trade-log-list'),

    btnChartPrice: document.getElementById('btn-chart-price'),
    btnChartIndex: document.getElementById('btn-chart-index'),

    analysisPanel: document.getElementById('analysis-panel'),
    analysisTitle: document.getElementById('analysis-title'),
    closeMoversGrid: document.getElementById('close-movers-grid'),
    analysisMechanism: document.getElementById('analysis-mechanism'),
    analysisCase: document.getElementById('analysis-case'),
    analysisHistory: document.getElementById('analysis-history'),
    btnNextDay: document.getElementById('btn-next-day'),

    historyPanel: document.getElementById('history-panel'),
    historyTabs: document.getElementById('history-tabs'),
    historyViewer: document.getElementById('history-viewer'),

    resultScreen: document.getElementById('result-screen'),
    resultGrade: document.getElementById('result-grade'),
    resultTitle: document.getElementById('result-title'),
    resultComment: document.getElementById('result-comment'),
    resultFinalAssets: document.getElementById('result-final-assets'),
    resultProfit: document.getElementById('result-profit'),
    resultReturnPct: document.getElementById('result-return-pct'),
    resultTradeCount: document.getElementById('result-trade-count'),
    resultBenchmarks: document.getElementById('result-benchmarks'),
    resultHistoryTbody: document.getElementById('result-history-tbody'),
    critiqueTitle: document.getElementById('critique-title'),
    critiqueSummary: document.getElementById('critique-summary'),
    critiquePoints: document.getElementById('critique-points'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    btnInspectDashboard: document.getElementById('btn-inspect-dashboard')
  };

  // Initialization
  function init() {
    populateGuideModal();
    bindEvents();
    renderAll();
  }

  function populateGuideModal() {
    const stocksHtml = STOCK_IDS.map((id) => {
      const s = STOCKS[id];
      return `
        <div class="guide-card">
          <strong>${s.name}</strong>
          <div>${s.origin} · ${s.sector}</div>
          <p style="margin:6px 0 0;color:#475569;">${s.description}</p>
        </div>
      `;
    }).join('');
    document.getElementById('guide-stocks').innerHTML = stocksHtml;

    const charsHtml = CHARACTERS.map(
      (c) => `
      <div class="guide-char-item">
        <strong>${c.name}</strong> <span style="color:#64748b;">(${c.origin})</span><br/>
        <span style="color:#475569;">${c.role}</span>
      </div>
    `
    ).join('');
    document.getElementById('guide-characters').innerHTML = charsHtml;
  }

  function bindEvents() {
    els.btnOpenGuide.addEventListener('click', () => {
      els.guideModal.classList.remove('hidden');
    });
    els.btnCloseGuide.addEventListener('click', () => {
      els.guideModal.classList.add('hidden');
    });
    els.guideModal.addEventListener('click', (e) => {
      if (e.target === els.guideModal) els.guideModal.classList.add('hidden');
    });

    els.btnResetGame.addEventListener('click', resetGame);
    els.btnPlayAgain.addEventListener('click', resetGame);

    els.btnConfirmNews.addEventListener('click', () => {
      if (state.phase !== 'NEWS') return;
      state.phase = 'TRADE';
      els.orderFeedback.textContent = '';
      renderAll();
    });

    els.btnSideBuy.addEventListener('click', () => {
      state.orderSide = 'BUY';
      els.orderQtyInput.value = 0;
      els.orderFeedback.textContent = '';
      renderOrderDesk();
    });

    els.btnSideSell.addEventListener('click', () => {
      state.orderSide = 'SELL';
      els.orderQtyInput.value = 0;
      els.orderFeedback.textContent = '';
      renderOrderDesk();
    });

    els.orderQtyInput.addEventListener('input', () => {
      updateOrderPreview();
    });

    document.querySelectorAll('.btn-pct').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pct = parseFloat(btn.dataset.pct);
        setQuickQty(pct);
      });
    });

    els.btnExecuteOrder.addEventListener('click', executeOrder);
    els.btnCloseMarket.addEventListener('click', closeMarket);
    els.btnNextDay.addEventListener('click', handleNextStep);

    els.btnChartPrice.addEventListener('click', () => {
      state.chartMode = 'price';
      renderCharts();
    });
    els.btnChartIndex.addEventListener('click', () => {
      state.chartMode = 'index';
      renderCharts();
    });

    els.btnInspectDashboard.addEventListener('click', () => {
      state.inspectingFromResult = true;
      state.phase = 'CLOSE';
      renderAll();
    });
  }

  function resetGame() {
    state = createInitialState();
    els.orderQtyInput.value = 0;
    els.orderFeedback.textContent = '';
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Trading actions
  function getMaxQty(stockId, side) {
    if (isHalted(stockId) || isDelisted(stockId)) return 0;
    const price = getCurrentPrice(stockId);
    if (price <= 0) return 0;
    if (side === 'BUY') {
      return Math.floor(state.cash / price);
    }
    return state.holdings[stockId].qty;
  }

  function setQuickQty(pct) {
    const maxQty = getMaxQty(state.selectedStock, state.orderSide);
    const qty = pct >= 1 ? maxQty : Math.floor(maxQty * pct);
    els.orderQtyInput.value = qty;
    updateOrderPreview();
  }

  function executeOrder() {
    if (state.phase !== 'TRADE') return;

    const id = state.selectedStock;
    if (isHalted(id) || isDelisted(id)) {
      showOrderFeedback('해당 종목은 거래정지 상태입니다.', 'up');
      return;
    }

    const qty = Math.floor(Number(els.orderQtyInput.value));
    if (!Number.isFinite(qty) || qty <= 0) {
      showOrderFeedback('1주 이상의 유효한 수량을 입력하세요.', 'down');
      return;
    }

    const price = getCurrentPrice(id);
    const totalAmount = qty * price;
    const holding = state.holdings[id];

    if (state.orderSide === 'BUY') {
      if (totalAmount > state.cash) {
        showOrderFeedback('주문 가능 현금이 부족합니다.', 'down');
        return;
      }
      const prevCost = holding.qty * holding.avgCost;
      holding.qty += qty;
      holding.avgCost = (prevCost + totalAmount) / holding.qty;
      state.cash -= totalAmount;

      state.trades.unshift({
        id: state.trades.length + 1,
        day: state.day,
        stockId: id,
        stockName: STOCKS[id].name,
        side: 'BUY',
        qty,
        price,
        amount: totalAmount
      });

      showOrderFeedback(`${STOCKS[id].name} ${qty.toLocaleString()}주 매수 체결!`, 'up');
    } else {
      if (qty > holding.qty) {
        showOrderFeedback('보유 수량을 초과해 매도할 수 없습니다.', 'down');
        return;
      }
      holding.qty -= qty;
      if (holding.qty === 0) {
        holding.avgCost = 0;
      }
      state.cash += totalAmount;

      state.trades.unshift({
        id: state.trades.length + 1,
        day: state.day,
        stockId: id,
        stockName: STOCKS[id].name,
        side: 'SELL',
        qty,
        price,
        amount: totalAmount
      });

      showOrderFeedback(`${STOCKS[id].name} ${qty.toLocaleString()}주 매도 체결!`, 'down');
    }

    els.orderQtyInput.value = 0;
    renderSummaryStrip();
    renderStockCards();
    renderOrderDesk();
    renderHoldings();
    renderTradeLog();
    renderCharts();
  }

  function showOrderFeedback(msg, cls) {
    els.orderFeedback.textContent = msg;
    els.orderFeedback.className = `order-feedback ${cls}`;
  }

  function closeMarket() {
    if (state.phase !== 'TRADE') return;
    state.phase = 'CLOSE';

    const dayData = getDayData(state.day);
    const { totalAssets, returnPct } = getPortfolioTotals();

    state.assetHistory.push({
      day: state.day,
      label: `${state.day}일차`,
      totalAssets,
      returnPct,
      prices: { ...dayData.closePrices }
    });

    if (!state.completedDays.includes(state.day)) {
      state.completedDays.push(state.day);
    }
    state.selectedHistoryDay = state.day;

    renderAll();
    els.analysisPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleNextStep() {
    if (state.day < 7) {
      state.day += 1;
      state.phase = 'NEWS';
      els.orderQtyInput.value = 0;
      els.orderFeedback.textContent = '';
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      state.phase = 'RESULT';
      state.inspectingFromResult = false;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // Rendering functions
  function renderAll() {
    const isResult = state.phase === 'RESULT';
    els.mainWorkspace.classList.toggle('hidden', isResult);
    els.resultScreen.classList.toggle('hidden', !isResult);

    renderHeader();
    renderSummaryStrip();

    if (isResult) {
      renderResultScreen();
      return;
    }

    renderBreakingNews();
    renderStockCards();
    renderOrderDesk();
    renderHoldings();
    renderTradeLog();
    renderCharts();
    renderAnalysisPanel();
    renderHistoryArchive();
  }

  function renderHeader() {
    const dayData = getDayData(state.day);
    els.headerDayBadge.textContent = `${state.day}일차 / 7일차`;
    els.headerEraBadge.textContent = dayData.eraLabel;

    const steps = [els.stepNews, els.stepTrade, els.stepClose];
    steps.forEach((el) => el.classList.remove('active', 'done'));

    if (state.phase === 'NEWS') {
      els.stepNews.classList.add('active');
    } else if (state.phase === 'TRADE') {
      els.stepNews.classList.add('done');
      els.stepTrade.classList.add('active');
    } else if (state.phase === 'CLOSE' || state.phase === 'RESULT') {
      els.stepNews.classList.add('done');
      els.stepTrade.classList.add('done');
      els.stepClose.classList.add('active');
    }
  }

  function renderSummaryStrip() {
    const { stockValue, totalAssets, profit, returnPct } = getPortfolioTotals();
    els.summaryTotalAssets.textContent = fmtKRW(totalAssets);

    els.summaryTotalReturn.textContent = `${fmtSignedKRW(profit)} (${fmtPct(returnPct)})`;
    els.summaryTotalReturn.className = `summary-value tabular ${colorClass(profit)}`;

    els.summaryCash.textContent = fmtKRW(state.cash);
    els.summaryStockValue.textContent = fmtKRW(stockValue);

    const statusMap = {
      NEWS: `${state.day}일차 속보 확인 중`,
      TRADE: `${state.day}일차 장중 주문 가능`,
      CLOSE: `${state.day}일차 장 마감 완료`,
      RESULT: '7일차 최종 정산 완료'
    };
    els.summaryMarketStatus.textContent = statusMap[state.phase];
  }

  function renderBreakingNews() {
    const d = getDayData(state.day);
    els.newsPanel.classList.toggle('phase-highlight', state.phase === 'NEWS');
    els.newsBadge.textContent = `${state.day}일차 속보`;
    els.newsHeadline.textContent = d.headline;
    els.newsText.textContent = d.breakingNews;
    els.newsHintText.textContent = d.marketHint;

    els.newsFigures.innerHTML = d.keyFigures
      .map((fig) => `<span class="figure-chip">${fig}</span>`)
      .join('');

    els.newsFooter.classList.toggle('hidden', state.phase !== 'NEWS');
  }

  function renderStockCards() {
    const html = STOCK_IDS.map((id) => {
      const s = STOCKS[id];
      const price = getCurrentPrice(id);
      const { diff, pct } = getDisplayDelta(id);
      const vol = getDisplayVolume(id);
      const halted = isHalted(id);
      const delisted = isDelisted(id);
      const holdingQty = state.holdings[id].qty;

      let priceLabel = fmtKRW(price);
      let changeLabel =
        state.day === 1 && state.phase !== 'CLOSE'
          ? '기준가 (0.00%)'
          : `${diff > 0 ? '▲' : diff < 0 ? '▼' : ''} ${fmtSignedKRW(diff)} (${fmtPct(pct)})`;
      let cls = state.day === 1 && state.phase !== 'CLOSE' ? 'flat' : colorClass(diff);

      if (delisted) {
        priceLabel = '0원 (상장폐지)';
        changeLabel = '▼ -18,000원 (-100.00%)';
        cls = 'down';
      } else if (halted) {
        changeLabel = '매매거래정지 (상폐 절차)';
        cls = 'down';
      }

      const statusBadge = delisted
        ? '<span class="stock-status-tag">상장폐지</span>'
        : halted
        ? '<span class="stock-status-tag">거래정지</span>'
        : '';

      return `
        <div class="stock-card ${state.selectedStock === id ? 'selected' : ''} ${delisted || halted ? 'delisted' : ''}" data-stock-id="${id}">
          <div class="stock-card-top">
            <div>
              <div class="stock-name-row">
                <span class="stock-name">${s.name}</span>
                <span class="stock-code">${s.code}</span>
                <span class="stock-origin-tag">${s.origin}</span>
                ${statusBadge}
              </div>
              <div class="stock-sector">${s.sector}</div>
            </div>
            <div class="stock-price-col">
              <div class="stock-price tabular ${cls}">${priceLabel}</div>
              <div class="stock-change tabular ${cls}">${changeLabel}</div>
            </div>
          </div>
          <div class="stock-card-bottom">
            <span>거래량: <strong class="tabular">${fmtVolume(vol)}</strong></span>
            <span>내 보유: <strong class="tabular">${holdingQty.toLocaleString()}주</strong></span>
          </div>
        </div>
      `;
    }).join('');

    els.stockCards.innerHTML = html;

    els.stockCards.querySelectorAll('.stock-card').forEach((card) => {
      card.addEventListener('click', () => {
        state.selectedStock = card.dataset.stockId;
        els.orderQtyInput.value = 0;
        els.orderFeedback.textContent = '';
        renderStockCards();
        renderOrderDesk();
      });
    });
  }

  function renderOrderDesk() {
    const canTrade = state.phase === 'TRADE';
    els.orderLockNotice.classList.toggle('hidden', canTrade);
    els.orderFormWrap.classList.toggle('locked', !canTrade);

    if (state.phase === 'NEWS') {
      els.orderPhaseBadge.textContent = '속보 확인 후 활성화';
    } else if (state.phase === 'TRADE') {
      els.orderPhaseBadge.textContent = '장중 주문 접수 중';
    } else {
      els.orderPhaseBadge.textContent = '장 마감 완료';
    }

    // Stock selector tabs
    els.orderStockTabs.innerHTML = STOCK_IDS.map(
      (id) => `
      <button type="button" class="stock-tab ${state.selectedStock === id ? 'active' : ''}" data-stock-id="${id}">
        ${STOCKS[id].name}
      </button>
    `
    ).join('');

    els.orderStockTabs.querySelectorAll('.stock-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.selectedStock = tab.dataset.stockId;
        els.orderQtyInput.value = 0;
        els.orderFeedback.textContent = '';
        renderStockCards();
        renderOrderDesk();
      });
    });

    const id = state.selectedStock;
    const s = STOCKS[id];
    const price = getCurrentPrice(id);
    const { diff, pct } = getDisplayDelta(id);
    const halted = isHalted(id);
    const delisted = isDelisted(id);

    els.orderStockName.textContent = s.name;
    els.orderStockOrigin.textContent = `${s.origin} · ${s.sector}`;

    if (delisted) {
      els.orderStockPrice.textContent = '0원 (상장폐지)';
      els.orderStockPrice.className = 'selected-stock-price tabular down';
      els.orderStockChange.textContent = '상장폐지 확정';
      els.orderStockChange.className = 'selected-stock-change tabular down';
    } else {
      els.orderStockPrice.textContent = fmtKRW(price);
      const cls = state.day === 1 && state.phase !== 'CLOSE' ? 'flat' : colorClass(diff);
      els.orderStockPrice.className = `selected-stock-price tabular ${cls}`;
      els.orderStockChange.textContent =
        state.day === 1 && state.phase !== 'CLOSE' ? '기준가' : `${fmtSignedKRW(diff)} (${fmtPct(pct)})`;
      els.orderStockChange.className = `selected-stock-change tabular ${cls}`;
    }

    els.orderHaltedAlert.classList.toggle('hidden', !halted);

    els.btnSideBuy.classList.toggle('active', state.orderSide === 'BUY');
    els.btnSideSell.classList.toggle('active', state.orderSide === 'SELL');

    const disableOrderControls = !canTrade || halted || delisted;
    els.orderQtyInput.disabled = disableOrderControls;
    els.btnExecuteOrder.disabled = disableOrderControls;
    document.querySelectorAll('.btn-pct').forEach((b) => {
      b.disabled = disableOrderControls;
    });

    if (state.orderSide === 'BUY') {
      els.btnExecuteOrder.textContent = `${s.name} 매수 주문 실행`;
      els.btnExecuteOrder.className = 'btn btn-buy btn-full';
    } else {
      els.btnExecuteOrder.textContent = `${s.name} 매도 주문 실행`;
      els.btnExecuteOrder.className = 'btn btn-sell btn-full';
    }

    els.btnCloseMarket.disabled = !canTrade;
    els.btnCloseMarket.textContent =
      state.day === 7 ? '7일차 최종 장 마감 및 결과 분석 실행' : `${state.day}일차 장 마감 및 결과 분석 실행`;

    updateOrderPreview();
  }

  function updateOrderPreview() {
    const id = state.selectedStock;
    const price = getCurrentPrice(id);
    const qty = Math.max(0, Math.floor(Number(els.orderQtyInput.value) || 0));
    const maxQty = getMaxQty(id, state.orderSide);

    els.orderPreviewAmount.textContent = fmtKRW(qty * price);
    if (state.orderSide === 'BUY') {
      els.orderAvailableLabel.textContent = '주문 가능 현금 (최대 매수)';
      els.orderAvailableValue.textContent = `${fmtKRW(state.cash)} (${maxQty.toLocaleString()}주)`;
    } else {
      els.orderAvailableLabel.textContent = '매도 가능 보유 수량';
      els.orderAvailableValue.textContent = `${maxQty.toLocaleString()}주`;
    }
  }

  function renderHoldings() {
    const rows = STOCK_IDS.map((id) => {
      const h = state.holdings[id];
      const curPrice = getCurrentPrice(id);
      const evalAmt = h.qty * curPrice;
      const costAmt = h.qty * h.avgCost;
      const pnl = evalAmt - costAmt;
      const pnlPct = costAmt > 0 ? (pnl / costAmt) * 100 : 0;
      const cls = h.qty === 0 ? 'flat' : colorClass(pnl);

      return `
        <tr>
          <td><strong>${STOCKS[id].name}</strong></td>
          <td class="num">${h.qty.toLocaleString()}주</td>
          <td class="num">${h.qty > 0 ? fmtKRW(h.avgCost) : '-'}</td>
          <td class="num">${isDelisted(id) ? '<span class="down">0원 (상폐)</span>' : fmtKRW(curPrice)}</td>
          <td class="num">${fmtKRW(evalAmt)}</td>
          <td class="num ${cls}">${h.qty > 0 ? `${fmtSignedKRW(pnl)} (${fmtPct(pnlPct)})` : '-'}</td>
        </tr>
      `;
    }).join('');

    els.holdingsTbody.innerHTML = rows;
  }

  function renderTradeLog() {
    els.tradeCountBadge.textContent = `총 ${state.trades.length}건`;
    if (state.trades.length === 0) {
      els.tradeLogList.innerHTML = '<div class="empty-state">아직 체결된 주문이 없습니다.</div>';
      return;
    }

    els.tradeLogList.innerHTML = state.trades
      .map(
        (t) => `
      <div class="trade-log-item">
        <div>
          <span class="trade-badge ${t.side === 'BUY' ? 'buy' : 'sell'}">${t.side === 'BUY' ? '매수' : '매도'}</span>
          <strong>${t.stockName}</strong>
          <span style="color:#64748b;">· ${t.day}일차</span>
        </div>
        <div class="tabular" style="text-align:right;">
          <strong>${t.qty.toLocaleString()}주</strong> @ ${fmtKRW(t.price)}<br/>
          <span style="color:#64748b;">${fmtKRW(t.amount)}</span>
        </div>
      </div>
    `
      )
      .join('');
  }

  function renderAnalysisPanel() {
    const showAnalysis = state.phase === 'CLOSE';
    els.analysisPanel.classList.toggle('hidden', !showAnalysis);
    if (!showAnalysis) return;

    const d = getDayData(state.day);
    els.analysisTitle.textContent = `${state.day}일차 장 마감 결과 및 3대 심층 분석`;
    els.analysisMechanism.textContent = d.analysis.mechanism;
    els.analysisCase.textContent = d.analysis.realWorldCase;
    els.analysisHistory.textContent = d.analysis.historyNote;

    els.closeMoversGrid.innerHTML = STOCK_IDS.map((id) => {
      const prev = getPrevClosePrice(id, state.day);
      const cur = d.closePrices[id];
      const pct = prev > 0 ? ((cur - prev) / prev) * 100 : 0;
      const cls = colorClass(pct);
      const priceStr = d.delisted[id] ? '0원 (상장폐지)' : `${fmtKRW(prev)} → ${fmtKRW(cur)}`;
      return `
        <div class="mover-card">
          <div class="mover-top">
            <span class="mover-name">${STOCKS[id].name}</span>
            <span class="mover-pct ${cls}">${fmtPct(pct)}</span>
          </div>
          <div style="font-size:12px;color:#475569;margin-bottom:6px;" class="tabular">
            ${priceStr} · 거래량 ${fmtVolume(d.volumes[id])}
          </div>
          <p class="mover-driver">${d.stockDrivers[id]}</p>
        </div>
      `;
    }).join('');

    if (state.inspectingFromResult && state.day === 7) {
      els.btnNextDay.textContent = '최종 수익률 성적표 및 사료 총평으로 돌아가기 →';
    } else if (state.day < 7) {
      els.btnNextDay.textContent = `${state.day + 1}일차 장 시작하기 →`;
    } else {
      els.btnNextDay.textContent = '최종 수익률 성적표 & 사료 총평 보기 →';
    }
  }

  function renderHistoryArchive() {
    const hasCompleted = state.completedDays.length > 0;
    els.historyPanel.classList.toggle('hidden', !hasCompleted);
    if (!hasCompleted) return;

    els.historyTabs.innerHTML = state.completedDays
      .map(
        (dayNum) => `
      <button type="button" class="history-tab ${state.selectedHistoryDay === dayNum ? 'active' : ''}" data-day="${dayNum}">
        ${dayNum}일차 마감 기록
      </button>
    `
      )
      .join('');

    els.historyTabs.querySelectorAll('.history-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedHistoryDay = Number(btn.dataset.day);
        renderHistoryArchive();
      });
    });

    if (state.selectedHistoryDay) {
      const d = getDayData(state.selectedHistoryDay);
      els.historyViewer.classList.remove('hidden');
      els.historyViewer.innerHTML = `
        <div style="margin-bottom:12px;">
          <strong style="font-size:15px;">[${d.day}일차] ${d.headline}</strong>
          <p style="margin:6px 0 0;font-size:13px;color:#475569;">${d.breakingNews}</p>
        </div>
        <div class="analysis-pillars">
          <div class="pillar-card pillar-mechanism">
            <div class="pillar-header"><span class="pillar-num">①</span><h3>실제 주식 시장 메커니즘</h3></div>
            <p class="pillar-body" style="margin-top:8px;">${d.analysis.mechanism}</p>
          </div>
          <div class="pillar-card pillar-case">
            <div class="pillar-header"><span class="pillar-num">②</span><h3>과거 실제 증시 유사 사례</h3></div>
            <p class="pillar-body" style="margin-top:8px;">${d.analysis.realWorldCase}</p>
          </div>
          <div class="pillar-card pillar-history">
            <div class="pillar-header"><span class="pillar-num">③</span><h3>『사기』 조선열전 사료 해설</h3></div>
            <p class="pillar-body" style="margin-top:8px;">${d.analysis.historyNote}</p>
          </div>
        </div>
      `;
    }
  }

  // Charts
  function renderCharts() {
    els.btnChartPrice.classList.toggle('active', state.chartMode === 'price');
    els.btnChartIndex.classList.toggle('active', state.chartMode === 'index');

    if (typeof Chart === 'undefined') return;

    const labels = state.assetHistory.map((h) => h.label);

    // 1. Cumulative Stock Price / Index Chart
    const priceDatasets = STOCK_IDS.map((id) => {
      const base = STOCKS[id].basePrice;
      const data = state.assetHistory.map((h) => {
        const p = h.prices[id];
        if (state.chartMode === 'price') return p;
        return Number((((p - base) / base) * 100).toFixed(2));
      });
      return {
        label: STOCKS[id].name,
        data,
        borderColor: STOCK_COLORS[id],
        backgroundColor: STOCK_COLORS[id],
        borderWidth: 2.5,
        tension: 0.2,
        pointRadius: 4,
        pointHoverRadius: 6
      };
    });

    if (charts.price) charts.price.destroy();
    charts.price = new Chart(document.getElementById('priceChart'), {
      type: 'line',
      data: { labels, datasets: priceDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) =>
                state.chartMode === 'price'
                  ? `${ctx.dataset.label}: ${fmtKRW(ctx.parsed.y)}`
                  : `${ctx.dataset.label}: ${fmtPct(ctx.parsed.y)}`
            }
          }
        },
        scales: {
          y: {
            ticks: {
              callback: (val) =>
                state.chartMode === 'price' ? Number(val).toLocaleString('ko-KR') + '원' : val + '%'
            }
          }
        }
      }
    });

    // 2. Daily Return (%) Bar Chart (completed days)
    const closedCount = state.completedDays.length;
    const dailyLabels = closedCount > 0 ? state.completedDays.map((d) => `${d}일차`) : ['대기 중'];
    const dailyDatasets = STOCK_IDS.map((id) => {
      const data =
        closedCount > 0
          ? state.completedDays.map((dayNum) => {
              const prev = getPrevClosePrice(id, dayNum);
              const cur = getDayData(dayNum).closePrices[id];
              return Number((((cur - prev) / prev) * 100).toFixed(2));
            })
          : [0];
      return {
        label: STOCKS[id].name,
        data,
        backgroundColor: (ctx) => {
          const v = ctx.raw;
          if (v > 0) return 'rgba(217, 45, 32, 0.8)';
          if (v < 0) return 'rgba(21, 94, 239, 0.8)';
          return 'rgba(148, 163, 184, 0.6)';
        },
        borderColor: STOCK_COLORS[id],
        borderWidth: 1
      };
    });

    if (charts.dailyReturn) charts.dailyReturn.destroy();
    charts.dailyReturn = new Chart(document.getElementById('dailyReturnChart'), {
      type: 'bar',
      data: { labels: dailyLabels, datasets: dailyDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${fmtPct(ctx.parsed.y)}`
            }
          }
        },
        scales: {
          y: {
            ticks: { callback: (val) => val + '%' }
          }
        }
      }
    });

    // 3. Portfolio Return (%) Line Chart (includes live current unrealized point)
    const portLabels = [...state.assetHistory.map((h) => h.label)];
    const portData = [...state.assetHistory.map((h) => Number(h.returnPct.toFixed(2)))];

    if (state.phase === 'TRADE') {
      const live = getPortfolioTotals();
      portLabels.push(`${state.day}일차(장중)`);
      portData.push(Number(live.returnPct.toFixed(2)));
    }

    const lastReturn = portData[portData.length - 1] || 0;
    const lineColor = lastReturn >= 0 ? '#d92d20' : '#155eef';
    const fillColor = lastReturn >= 0 ? 'rgba(217, 45, 32, 0.12)' : 'rgba(21, 94, 239, 0.12)';

    if (charts.portfolio) charts.portfolio.destroy();
    charts.portfolio = new Chart(document.getElementById('portfolioChart'), {
      type: 'line',
      data: {
        labels: portLabels,
        datasets: [
          {
            label: '누적 수익률 (%)',
            data: portData,
            borderColor: lineColor,
            backgroundColor: fillColor,
            fill: true,
            borderWidth: 2.5,
            tension: 0.25,
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => `누적 수익률: ${fmtPct(ctx.parsed.y)}`
            }
          }
        },
        scales: {
          y: {
            ticks: { callback: (val) => val + '%' }
          }
        }
      }
    });
  }

  // Final Result Screen
  function renderResultScreen() {
    const { totalAssets, profit, returnPct } = getPortfolioTotals();
    const gradeObj =
      INVESTOR_GRADES.find((g) => returnPct >= g.minReturn) ||
      INVESTOR_GRADES[INVESTOR_GRADES.length - 1];

    els.resultGrade.textContent = gradeObj.grade;
    els.resultTitle.textContent = gradeObj.title;
    els.resultComment.textContent = gradeObj.comment;
    els.resultFinalAssets.textContent = fmtKRW(totalAssets);

    els.resultProfit.textContent = fmtSignedKRW(profit);
    els.resultProfit.className = `tabular ${colorClass(profit)}`;

    els.resultReturnPct.textContent = fmtPct(returnPct);
    els.resultReturnPct.className = `tabular ${colorClass(returnPct)}`;

    els.resultTradeCount.textContent = `${state.trades.length}회`;

    // Benchmark comparisons
    const day7Close = DAYS_DATA[6].closePrices;
    const benchmarks = [
      {
        name: '내 최종 투자 성과',
        assets: totalAssets,
        pct: returnPct,
        isMine: true
      },
      {
        name: '한(韓)반도체 1일차 전액 매수 후 보유 (Buy & Hold)',
        assets: Math.floor(INITIAL_CASH / STOCKS.HAN.basePrice) * day7Close.HAN + (INITIAL_CASH % STOCKS.HAN.basePrice),
        pct: ((day7Close.HAN - STOCKS.HAN.basePrice) / STOCKS.HAN.basePrice) * 100
      },
      {
        name: '연비디아 1일차 전액 매수 후 보유 (Buy & Hold)',
        assets: Math.floor(INITIAL_CASH / STOCKS.YVD.basePrice) * day7Close.YVD,
        pct: ((day7Close.YVD - STOCKS.YVD.basePrice) / STOCKS.YVD.basePrice) * 100
      },
      {
        name: '조선 전자 끝까지 보유 (상장폐지 시나리오)',
        assets: 0,
        pct: -100
      },
      {
        name: '전 기간 100% 현금 관망',
        assets: INITIAL_CASH,
        pct: 0
      }
    ];

    els.resultBenchmarks.innerHTML = benchmarks
      .map(
        (b) => `
      <div class="benchmark-item ${b.isMine ? 'mine' : ''}">
        <div>
          <strong>${b.name}</strong>
          <div style="font-size:12px;color:#64748b;" class="tabular">최종 평가액 ${fmtKRW(b.assets)}</div>
        </div>
        <strong class="tabular ${colorClass(b.pct)}" style="font-size:15px;">${fmtPct(b.pct)}</strong>
      </div>
    `
      )
      .join('');

    // History table
    els.resultHistoryTbody.innerHTML = state.assetHistory
      .map(
        (h) => `
      <tr>
        <td><strong>${h.label}</strong></td>
        <td class="num">${fmtKRW(h.prices.HAN)}</td>
        <td class="num">${h.prices.JSE === 0 ? '<span class="down">상장폐지(0원)</span>' : fmtKRW(h.prices.JSE)}</td>
        <td class="num">${fmtKRW(h.prices.YVD)}</td>
        <td class="num">${fmtKRW(h.totalAssets)}</td>
        <td class="num ${colorClass(h.returnPct)}">${fmtPct(h.returnPct)}</td>
      </tr>
    `
      )
      .join('');

    // Historical critique
    els.critiqueTitle.textContent = HISTORICAL_CRITIQUE.title;
    els.critiqueSummary.textContent = HISTORICAL_CRITIQUE.summary;
    els.critiquePoints.innerHTML = HISTORICAL_CRITIQUE.points
      .map(
        (pt) => `
      <article class="critique-card">
        <h3>${pt.heading}</h3>
        <p>${pt.body}</p>
      </article>
    `
      )
      .join('');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
