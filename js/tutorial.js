/* ============================================================================
   VVTS TowerLineSim — 10-Step Interactive Coach-Led Guided Session
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const STEPS = [
    {
      num: 1,
      title: 'Khám phá Trạm KSKL VVTS, ATIS & Điểm nóng AIP',
      desc: 'Đọc thanh ATIS màu xanh trên cùng để biết hướng gió và đường băng đang khai thác (RWY 25L/25R). Sau đó bấm nút "Đã nắm thông tin / Tiếp tục" hoặc mở Sổ tay / nhấp vào Hot Spot HS1–HS6 trên bản đồ.',
      phrase: 'ATIS K: VVTS 25012KT 9999 FEW020 Q1010 — ARR 25R / DEP 25L',
      highlightSelector: '#atis-pill',
      manualOk: true,
      autoActionLabel: 'Đã nắm ATIS → Bước 2',
      check: (evt) => evt.type === 'ATIS_CLICK' || evt.type === 'HS_CLICK' || evt.type === 'HANDBOOK_OPEN' || evt.type === 'MANUAL_NEXT'
    },
    {
      num: 2,
      title: 'Chọn tàu bay & Thử nghiệm Push-to-Talk (PTT)',
      desc: 'Nhấp chọn băng phi diễn HVN244 (Vietnam 244 — A321 đỗ tại bãi 75, Nhà ga T3, khu vực GND 1). Bạn có thể giữ phím Space (hoặc nút PTT) để nói, gõ lệnh tiếng Anh/Việt, hoặc bấm nút nhanh.',
      phrase: 'Chọn tàu bay: HVN244 (T3 Stand 75)',
      highlightSelector: '[data-cs="HVN244"]',
      autoFlightCs: 'HVN244',
      autoCmd: 'SELECT',
      autoActionLabel: 'Chọn HVN244',
      check: (evt) => evt.type === 'SELECT' && evt.cs === 'HVN244'
    },
    {
      num: 3,
      title: 'Clearance Delivery: Cấp huấn lệnh đường bay IFR',
      desc: 'HVN244 xin phép khởi hành đi Hà Nội (VVNB) theo SID TANSON1A. Hãy bấm "Cấp IFR / Squawk" hoặc giữ PTT và đọc câu lệnh mẫu bên dưới.',
      phrase: 'Vietnam 244, cleared to Hanoi via TANSON1A, climb 5000, squawk 2441',
      highlightSelector: '#btn-cmd-clr',
      autoFlightCs: 'HVN244',
      autoCmd: 'CLR_IFR',
      autoActionLabel: 'Điền & Gửi lệnh IFR',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'CLR_IFR' && evt.cs === 'HVN244'
    },
    {
      num: 4,
      title: 'Ground 1 (121.9 MHz): Đẩy lùi & Khởi động động cơ',
      desc: 'Chuyển sang nghiệp vụ GND 1 (quản lý T3, S6–S10, V). Hãy phê duyệt Pushback & Start-up cho HVN244 ra đường lăn Y / V.',
      phrase: 'Vietnam 244, pushback and start-up approved',
      highlightSelector: '#btn-cmd-push',
      autoFlightCs: 'HVN244',
      autoCmd: 'PUSHBACK',
      autoActionLabel: 'Gửi lệnh Đẩy lùi',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'PUSHBACK' && evt.cs === 'HVN244'
    },
    {
      num: 5,
      title: 'Ground 1 → Ground 2: Cấp lệnh lăn Taxi ra RWY 25L',
      desc: 'Khi HVN244 đẩy lùi xong, cấp lệnh lăn qua trục V và S (lưu ý qua ranh giới GND 1/GND 2 tại S5 và các điểm nóng HS6, HS5, HS1, HS2!).',
      phrase: 'Vietnam 244, taxi to holding point RWY 25L via V, S',
      highlightSelector: '#btn-cmd-taxi',
      autoFlightCs: 'HVN244',
      autoCmd: 'TAXI',
      autoActionLabel: 'Cấp lệnh Taxi ra 25L',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'TAXI' && evt.cs === 'HVN244'
    },
    {
      num: 6,
      title: 'Tower (118.7 MHz): Lên đường băng chờ (Line Up & Wait)',
      desc: 'Khi HVN244 đã dừng tại vạch chờ đầu 25L (tăng tốc độ lên 2x/4x nếu muốn chờ nhanh hơn), hãy cấp lệnh Line Up and Wait RWY 25L.',
      phrase: 'Vietnam 244, Runway 25L, line up and wait',
      highlightSelector: '#btn-cmd-lineup',
      autoFlightCs: 'HVN244',
      autoCmd: 'LINEUP',
      autoActionLabel: 'Gửi lệnh Line Up 25L',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'LINEUP' && evt.cs === 'HVN244'
    },
    {
      num: 7,
      title: 'Tower (118.7 MHz): Cho phép Cất cánh RWY 25L',
      desc: 'Kiểm tra đường băng 25L hoàn toàn trống (không có đèn đỏ chiếm dụng), sau đó cấp lệnh Cleared for Takeoff cho HVN244. Sau khi cất cánh sẽ tự chuyển APP 120.5.',
      phrase: 'Vietnam 244, Runway 25L, cleared for takeoff',
      highlightSelector: '#btn-cmd-takeoff',
      autoFlightCs: 'HVN244',
      autoCmd: 'TAKEOFF',
      autoActionLabel: 'Cấp phép Cất cánh!',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'TAKEOFF' && evt.cs === 'HVN244'
    },
    {
      num: 8,
      title: 'Tower Arrival: Cấp phép Hạ cánh RWY 25R cho SIA186',
      desc: 'Chọn SIA186 (Singapore 186 — B789 tàu nặng hạng H) đang tiếp cận ILS RWY 25R phía Bắc. Hãy cấp phép hạ cánh trước khi tàu bay qua ngưỡng!',
      phrase: 'Singapore 186, Runway 25R, cleared to land',
      highlightSelector: '#btn-cmd-land',
      autoFlightCs: 'SIA186',
      autoCmd: 'LAND',
      autoActionLabel: 'Cấp phép Hạ cánh 25R',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'LAND' && evt.cs === 'SIA186'
    },
    {
      num: 9,
      title: 'Tower Runway Crossing: Cho SIA186 cắt ngang RWY 25L',
      desc: 'SIA186 (tàu nặng B789) sẽ xả đà dài tới cuối đường băng 25R, thoát qua lối P6 và dừng chờ trước đường băng 25L (tàu hạng trung/nhẹ thoát tại P5). Kiểm tra 25L trống rồi cấp Cross RWY 25L!',
      phrase: 'Singapore 186, cross Runway 25L',
      highlightSelector: '#btn-cmd-cross',
      autoFlightCs: 'SIA186',
      autoCmd: 'CROSS_RWY',
      autoActionLabel: 'Cho phép cắt RWY 25L',
      check: (evt) => evt.type === 'CMD' && evt.cmd === 'CROSS_RWY' && evt.cs === 'SIA186'
    },
    {
      num: 10,
      title: 'GND 2 & Xử lý An toàn: Dẫn về T2 & Thực hành Hold / Go-Around',
      desc: 'Hãy cấp lệnh Taxi cho SIA186 về Stand 18 (Nhà ga Quốc tế T2) hoặc bấm Hold Position / Go Around trên bất kỳ tàu bay nào để hoàn thành chứng chỉ Tập sự ATCO VVTS!',
      phrase: 'Singapore 186, taxi to stand 18 via S, V, Y  |  (hoặc HOLD POSITION)',
      highlightSelector: '#btn-cmd-hold',
      autoFlightCs: 'SIA186',
      autoCmd: 'TAXI',
      autoActionLabel: 'Hoàn tất dẫn SIA186 về T2',
      check: (evt) => evt.type === 'CMD' && ((evt.cmd === 'TAXI' && evt.cs === 'SIA186') || evt.cmd === 'HOLD' || evt.cmd === 'GOAROUND')
    }
  ];

  let active = false;
  let stepIndex = 0;
  let completed = false;
  let onUpdateCb = null;

  function init(onUpdate) {
    onUpdateCb = onUpdate;
  }

  function start() {
    active = true;
    completed = false;
    stepIndex = 0;
    notify();
  }

  function stop() {
    active = false;
    clearHighlights();
    notify();
  }

  function nextStep() {
    if (!active) return;
    if (window.VVTS.AUDIO) window.VVTS.AUDIO.playStepComplete();
    if (stepIndex < STEPS.length - 1) {
      stepIndex++;
      notify();
    } else {
      completed = true;
      clearHighlights();
      notify();
    }
  }

  function prevStep() {
    if (!active || stepIndex === 0) return;
    completed = false;
    stepIndex--;
    notify();
  }

  function notifyEvent(evt) {
    if (!active || completed) return false;
    const step = STEPS[stepIndex];
    if (step && step.check(evt)) {
      nextStep();
      return true;
    }
    return false;
  }

  function getCurrentStep() {
    if (!active) return null;
    if (completed) {
      return {
        num: STEPS.length,
        completed: true,
        title: 'Chúc mừng! Bạn đã hoàn thành ca trực Hướng dẫn 10 bước tại VVTS',
        desc: 'Bạn đã thành thạo quy trình Clearance Delivery → GND 1 (121.9) → GND 2 (121.6) → TWR (118.7) → Cắt đường băng & Dẫn về cầu ống lồng T2. Giờ bạn có thể chuyển sang Ca hỗn hợp, Giờ cao điểm, Ca đêm Cargo hoặc nạp lịch bay thực tế!',
        phrase: 'Chế độ tự do đã sẵn sàng — Chúc ca trực an toàn!'
      };
    }
    return STEPS[stepIndex];
  }

  function clearHighlights() {
    document.querySelectorAll('.coach-highlight').forEach(el => el.classList.remove('coach-highlight'));
  }

  function applyHighlight() {
    clearHighlights();
    if (!active || completed) return;
    const step = STEPS[stepIndex];
    if (step && step.highlightSelector) {
      const target = document.querySelector(step.highlightSelector);
      if (target) target.classList.add('coach-highlight');
    }
  }

  function notify() {
    applyHighlight();
    if (onUpdateCb) onUpdateCb(getCurrentStep(), active, stepIndex, STEPS.length, completed);
  }

  window.VVTS.TUTORIAL = {
    STEPS,
    init,
    start,
    stop,
    nextStep,
    prevStep,
    notifyEvent,
    getCurrentStep,
    applyHighlight,
    isActive: () => active,
    isCompleted: () => completed
  };
})();
