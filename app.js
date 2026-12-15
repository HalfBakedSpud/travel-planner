(() => {
  "use strict";

  const STORAGE_KEY = "personal_travel_planner_v1";
  const ACTIVE_MODE_KEY = "personal_travel_planner_active_mode_v1";
  const ARCHIVE_STORAGE_KEY = "personal_travel_planner_archive_v1";
  const AUTH_TOKEN_KEY = "personal_travel_planner_auth_token_v1";
  const LOCAL_UPDATED_AT_KEY = "personal_travel_planner_local_updated_at_v1";
  const SYNC_ROOM_ID_KEY = "travel_planner_sync_room_id";
  const SYNC_ROOM_PW_KEY = "travel_planner_sync_room_pw";
  const MAX_TRIP_DAYS = 60;
  const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];

  const WORLD_AIRPORTS = Array.isArray(window.WORLD_AIRPORTS) ? window.WORLD_AIRPORTS : [];
  const POPULAR_DEPARTURE_CODES = Array.isArray(window.POPULAR_DEPARTURE_CODES)
    ? window.POPULAR_DEPARTURE_CODES
    : ["ICN", "GMP", "PUS", "CJU"];
  const POPULAR_ARRIVAL_CODES = Array.isArray(window.POPULAR_ARRIVAL_CODES)
    ? window.POPULAR_ARRIVAL_CODES
    : ["NRT", "KIX", "FUK", "CDG", "LHR", "JFK"];

  const getHolidayName =
    typeof window.getKoreanHolidayName === "function" ? window.getKoreanHolidayName : () => "";

  const defaultFlightState = () => ({
    departure: "ICN - 인천 (대한민국)",
    arrival: "",
    confirmed: false,
    airline: "",
    outboundTime: "",
    inboundTime: "",
    price: null,
    googleFlightsUrl: "",
    aiResult: null,
  });

  const defaultAiItineraryState = () => ({
    city: "",
    styles: ["맛집·카페", "핵심 관광지"],
    companionType: "혼자 여행",
    transport: "대중교통·도보",
    lodgingMoveStyle: "auto",
    extraRequest: "",
    includePacking: true,
    usedModel: "",
  });

  const defaultHotelsState = () => ({
    city: "",
    parkingPref: "any",
    defaultRoomCount: null,
    defaultRoomsManual: false,
    wholeStayMode: false,
    splitConsecutiveStay: false,
    activeNightKey: "1",
    locationsByKey: {},
    recommendedReasonsByKey: {},
    roomsByKey: {},
    conceptsByKey: {},
    recommendationsByKey: {},
    confirmedByKey: {},
  });

  const defaultVisualState = () => ({
    imageUrl: "",
    imageDataUrl: "",
    style: "map",
    aspectRatio: "3:4",
    createdAt: "",
  });

  const DEFAULT_EXCHANGE_RATES = {
    JPY: 900, // 100 JPY -> KRW
    USD: 1430,
    EUR: 1520,
    TWD: 44,
    VND: 5.6, // 100 VND -> KRW
    THB: 41,
  };

  const defaultWeatherState = () => ({
    key: "",
    city: "",
    forecastType: "",
    tempMinOverall: null,
    tempMaxOverall: null,
    coords: null,
    overallSummary: "",
    outfitGuide: "",
    weatherPackingList: [],
    daily: [],
  });

  const defaultRentalCarState = () => ({
    expanded: false,
    pickupPoint: "",
    carClassPref: "전체 추천",
    winterGear: false,
    winterGearManual: false,
    summary: "",
    usedModel: "",
    rentalDays: 1,
    platformLinks: [],
    linksDirty: false,
    recommendations: [],
    confirmed: null,
  });

  const defaultDomesticTransportState = () => ({
    tab: "car", // "car" | "train" | "bus" | "domestic_flight"
    carSubMode: "own", // "own" | "rental"
    carOrigin: "",
    carDest: "",
    trainOrigin: "",
    trainDest: "",
    busOrigin: "",
    busDest: "",
    flightOrigin: "GMP - 서울 김포",
    flightDest: "CJU - 제주",
    confirmed: false,
    confirmedTab: "car",
    title: "",
    outbound: "",
    inbound: "",
    price: null,
    aiResult: null,
  });

  const defaultState = (mode = "overseas") => {
    const isDomestic = mode === "domestic";
    const hotels = defaultHotelsState();
    const aiItinerary = defaultAiItineraryState();
    if (isDomestic) {
      hotels.parkingPref = "free_first";
      aiItinerary.transport = "렌터카";
    }
    return {
      mode: isDomestic ? "domestic" : "overseas",
      currentSavedTripId: null,
      currentSavedTripName: "",
      title: "",
      startDate: "",
      endDate: "",
      adults: 1,
      nextDayWorkday: false,
      nextDayWorkdayManual: false,
      activeDay: 1,
      flight: defaultFlightState(),
      domesticTransport: defaultDomesticTransportState(),
      aiItinerary,
      hotels,
      visual: defaultVisualState(),
      weather: defaultWeatherState(),
      rentalCar: defaultRentalCarState(),
      schedulesByDay: {},
      checklist: [],
      expenses: [],
      expenseSplitMode: "total",
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      exchangeRatesUpdatedAt: "",
      exchangeRatesExpanded: !isDomestic,
      cashTargetCurrency: "JPY",
      cashTargetCurrencyManual: false,
      includeCashBuffer: true,
      flightCollapsed: false,
      domTransportCollapsed: false,
      hotelCollapsed: false,
      checklistCollapsed: false,
    };
  };

  function getDraftStorageKey(mode) {
    return mode === "domestic" ? "travelPlanner_domestic" : "travelPlanner_overseas";
  }

  function loadActiveMode() {
    try {
      const saved = localStorage.getItem(ACTIVE_MODE_KEY);
      return saved === "domestic" ? "domestic" : "overseas";
    } catch {
      return "overseas";
    }
  }

  function loadArchiveTrips() {
    try {
      const raw = localStorage.getItem(ARCHIVE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveArchiveTrips() {
    if (window.__isRestoring) return;
    try {
      localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archiveTrips));
    } catch {
      // 용량 초과 시 보관함 썸네일 Base64를 덜어내어 일정 데이터 유실 방지
      try {
        const slimTrips = archiveTrips.map((t) => {
          if (!t?.snapshot?.visual?.imageDataUrl) return t;
          return {
            ...t,
            snapshot: {
              ...t.snapshot,
              visual: { ...t.snapshot.visual, imageDataUrl: "" },
            },
          };
        });
        localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(slimTrips));
      } catch {
        // ignore storage quota errors
      }
    }
    if (!isApplyingCloudSync) {
      hasLocalEditSinceLoad = true;
      setLocalUpdatedAt(new Date().toISOString());
      scheduleCloudSync();
    }
  }

  let currentMode = loadActiveMode();
  let archiveTrips = loadArchiveTrips();
  let activeArchiveFilter = "all";
  let saveTripModalContext = { mode: "create", targetId: null }; // "create" | "update" | "rename"

  const DAY_COLORS = [
    "#E53935", // Day 1 빨강
    "#1E88E5", // Day 2 파랑
    "#43A047", // Day 3 초록
    "#FB8C00", // Day 4 주황
    "#8E24AA", // Day 5 보라
    "#00897B", // Day 6 청록
    "#D81B60", // Day 7 진분홍
    "#3949AB", // Day 8 남색
  ];

  function getDayColor(dayNum) {
    return DAY_COLORS[(Math.max(1, Number(dayNum) || 1) - 1) % DAY_COLORS.length];
  }

  let courseMapInstance = null;
  let courseMapLayerGroup = null;
  let courseMapActiveFilter = "all";

  let state = loadState(currentMode);
  let editingTarget = null; // { dayKey, id }
  let isEditingFlight = false;
  let isEditingDomTransport = false;
  let isEditingHotel = false;
  let isEditingRentalFuel = false;
  let isAiResultsCollapsed = false;
  let isDomAiResultsCollapsed = false;
  let hotelCollapsedByKey = {};
  let lastAutoCity = "";
  let uploadedScreenshots = []; // 해외 항공권 스크린샷
  let domUploadedScreenshots = []; // 국내 이동수단 시간표 스크린샷
  let hotelUploadedScreenshots = []; // 숙소 스크린샷
  let saveToastTimer = null;
  const MAX_SCREENSHOTS = 6;

  const OVERSEAS_HOTEL_CONCEPTS = [
    { label: "가성비 비즈니스 호텔", value: "가성비 비즈니스 호텔" },
    { label: "온천 료칸", value: "온천 료칸" },
    { label: "감성 부티크", value: "감성 부티크 호텔" },
    { label: "가족 리조트", value: "가족 리조트" },
    { label: "역 근처 호텔", value: "역 근처 깔끔한 시티 호텔" },
  ];

  const DOMESTIC_HOTEL_CONCEPTS = [
    { label: "가성비 비즈니스·호텔", value: "가성비 비즈니스·호텔" },
    { label: "오션뷰 호텔·리조트", value: "오션뷰 호텔·리조트" },
    { label: "감성 펜션·풀빌라", value: "감성 펜션·풀빌라" },
    { label: "한옥·스테이", value: "한옥·스테이" },
    { label: "온천·스파 숙소", value: "온천·스파 숙소" },
  ];

  // 커스텀 달력 상태
  const initialCalDate = new Date();
  let calViewYear = initialCalDate.getFullYear();
  let calViewMonth = initialCalDate.getMonth();
  let calActiveField = "start"; // "start" | "end"

  // DOM 요소 참조
  const el = {
    exportMobileHtmlBtn: document.getElementById("exportMobileHtmlBtn"),
    copyKakaoSummaryBtn: document.getElementById("copyKakaoSummaryBtn"),
    appToast: document.getElementById("appToast"),
    openArchiveBtn: document.getElementById("openArchiveBtn"),
    archiveCountBadge: document.getElementById("archiveCountBadge"),
    saveTripToArchiveBtn: document.getElementById("saveTripToArchiveBtn"),
    modeOverseasBtn: document.getElementById("modeOverseasBtn"),
    modeDomesticBtn: document.getElementById("modeDomesticBtn"),
    editingTripBanner: document.getElementById("editingTripBanner"),
    editingTripName: document.getElementById("editingTripName"),
    startNewTripBtn: document.getElementById("startNewTripBtn"),

    tripTitle: document.getElementById("tripTitle"),
    tripDatesWrap: document.getElementById("tripDatesWrap"),
    startDate: document.getElementById("startDate"),
    endDate: document.getElementById("endDate"),
    startDateTrigger: document.getElementById("startDateTrigger"),
    endDateTrigger: document.getElementById("endDateTrigger"),
    startDateText: document.getElementById("startDateText"),
    endDateText: document.getElementById("endDateText"),
    clearStartDateBtn: document.getElementById("clearStartDateBtn"),
    clearEndDateBtn: document.getElementById("clearEndDateBtn"),
    koreanCalendarPopover: document.getElementById("koreanCalendarPopover"),
    calPrevMonthBtn: document.getElementById("calPrevMonthBtn"),
    calNextMonthBtn: document.getElementById("calNextMonthBtn"),
    calMonthTitle: document.getElementById("calMonthTitle"),
    calStepHint: document.getElementById("calStepHint"),
    calDaysGrid: document.getElementById("calDaysGrid"),
    calTodayBtn: document.getElementById("calTodayBtn"),
    calClearBtn: document.getElementById("calClearBtn"),
    calCloseBtn: document.getElementById("calCloseBtn"),
    nextDayWorkdayToggle: document.getElementById("nextDayWorkdayToggle"),
    workdayStatusBadge: document.getElementById("workdayStatusBadge"),
    tripDuration: document.getElementById("tripDuration"),
    adultsDecreaseBtn: document.getElementById("adultsDecreaseBtn"),
    adultsIncreaseBtn: document.getElementById("adultsIncreaseBtn"),
    adultsValue: document.getElementById("adultsValue"),
    dateErrorHint: document.getElementById("dateErrorHint"),
    saveStatus: document.getElementById("saveStatus"),
    saveStatusText: document.getElementById("saveStatusText"),
    cloudSyncStatus: document.getElementById("cloudSyncStatus"),
    openRoomModalBtn: document.getElementById("openRoomModalBtn"),
    currentRoomLabel: document.getElementById("currentRoomLabel"),
    cloudPullBtn: document.getElementById("cloudPullBtn"),
    resetDataBtn: document.getElementById("resetDataBtn"),
    roomSyncModal: document.getElementById("roomSyncModal"),
    closeRoomModalBtn: document.getElementById("closeRoomModalBtn"),
    roomEnterForm: document.getElementById("roomEnterForm"),
    roomIdInput: document.getElementById("roomIdInput"),
    roomPasswordInput: document.getElementById("roomPasswordInput"),
    roomModalHint: document.getElementById("roomModalHint"),
    applyRoomSyncBtn: document.getElementById("applyRoomSyncBtn"),
    roomChangeTargetLabel: document.getElementById("roomChangeTargetLabel"),
    newRoomPasswordInput: document.getElementById("newRoomPasswordInput"),
    roomPasswordChangeHint: document.getElementById("roomPasswordChangeHint"),
    changeRoomPasswordBtn: document.getElementById("changeRoomPasswordBtn"),

    flightCard: document.getElementById("flightCard"),
    flightCollapsedSummary: document.getElementById("flightCollapsedSummary"),
    flightCollapseBtn: document.getElementById("flightCollapseBtn"),
    flightCardBody: document.getElementById("flightCardBody"),
    flightDateSummary: document.getElementById("flightDateSummary"),
    flightStatusPill: document.getElementById("flightStatusPill"),
    departureCombobox: document.getElementById("departureCombobox"),
    departureAirport: document.getElementById("departureAirport"),
    departureDropdown: document.getElementById("departureDropdown"),
    arrivalCombobox: document.getElementById("arrivalCombobox"),
    arrivalAirport: document.getElementById("arrivalAirport"),
    arrivalDropdown: document.getElementById("arrivalDropdown"),
    flightSearchBtns: document.querySelectorAll("[data-flight-provider]"),
    flightSearchHint: document.getElementById("flightSearchHint"),
    aiRecommendBtn: document.getElementById("aiRecommendBtn"),
    aiRecommendBtnText: document.getElementById("aiRecommendBtnText"),
    screenshotPanel: document.getElementById("screenshotPanel"),
    screenshotCountText: document.getElementById("screenshotCountText"),
    clearScreenshotsBtn: document.getElementById("clearScreenshotsBtn"),
    screenshotDropzone: document.getElementById("screenshotDropzone"),
    screenshotFileInput: document.getElementById("screenshotFileInput"),
    selectScreenshotBtn: document.getElementById("selectScreenshotBtn"),
    screenshotThumbGrid: document.getElementById("screenshotThumbGrid"),
    analyzeScreenshotsBtn: document.getElementById("analyzeScreenshotsBtn"),
    analyzeScreenshotsBtnText: document.getElementById("analyzeScreenshotsBtnText"),
    aiRecommendLoading: document.getElementById("aiRecommendLoading"),
    aiLoadingTitle: document.getElementById("aiLoadingTitle"),
    aiLoadingDesc: document.getElementById("aiLoadingDesc"),
    aiRecommendError: document.getElementById("aiRecommendError"),
    aiResultsWrap: document.getElementById("aiResultsWrap"),
    aiResultsTitle: document.getElementById("aiResultsTitle"),
    aiResultsSummary: document.getElementById("aiResultsSummary"),
    aiResultsMeta: document.getElementById("aiResultsMeta"),
    flightUsedModelBadge: document.getElementById("flightUsedModelBadge"),
    aiResultsToggleBtn: document.getElementById("aiResultsToggleBtn"),
    aiRecommendList: document.getElementById("aiRecommendList"),
    confirmedFlightBox: document.getElementById("confirmedFlightBox"),
    confirmedRouteBadge: document.getElementById("confirmedRouteBadge"),
    confirmedAirlineText: document.getElementById("confirmedAirlineText"),
    confirmedOutboundText: document.getElementById("confirmedOutboundText"),
    confirmedInboundText: document.getElementById("confirmedInboundText"),
    confirmedPriceText: document.getElementById("confirmedPriceText"),
    confirmedPricePerPerson: document.getElementById("confirmedPricePerPerson"),
    confirmedGoogleFlightsLink: document.getElementById("confirmedGoogleFlightsLink"),
    editConfirmedFlightBtn: document.getElementById("editConfirmedFlightBtn"),
    clearConfirmedFlightBtn: document.getElementById("clearConfirmedFlightBtn"),
    flightConfirmForm: document.getElementById("flightConfirmForm"),
    flightAirline: document.getElementById("flightAirline"),
    flightOutboundTime: document.getElementById("flightOutboundTime"),
    flightInboundTime: document.getElementById("flightInboundTime"),
    flightPrice: document.getElementById("flightPrice"),
    flightConfirmHint: document.getElementById("flightConfirmHint"),
    cancelFlightEditBtn: document.getElementById("cancelFlightEditBtn"),

    domesticTransportCard: document.getElementById("domesticTransportCard"),
    domTransportCollapsedSummary: document.getElementById("domTransportCollapsedSummary"),
    domTransportCollapseBtn: document.getElementById("domTransportCollapseBtn"),
    domTransportCardBody: document.getElementById("domTransportCardBody"),
    domTransportDateSummary: document.getElementById("domTransportDateSummary"),
    domTransportStatusPill: document.getElementById("domTransportStatusPill"),
    domTransportTabs: document.querySelectorAll("[data-dom-tab]"),
    domCarSubBtns: document.querySelectorAll("[data-dom-car-mode]"),
    domPanelCar: document.getElementById("domPanelCar"),
    domPanelTrain: document.getElementById("domPanelTrain"),
    domPanelBus: document.getElementById("domPanelBus"),
    domPanelFlight: document.getElementById("domPanelFlight"),
    domCarOrigin: document.getElementById("domCarOrigin"),
    domCarDest: document.getElementById("domCarDest"),
    domTrainOrigin: document.getElementById("domTrainOrigin"),
    domTrainDest: document.getElementById("domTrainDest"),
    domBusOrigin: document.getElementById("domBusOrigin"),
    domBusDest: document.getElementById("domBusDest"),
    domFlightOrigin: document.getElementById("domFlightOrigin"),
    domFlightDest: document.getElementById("domFlightDest"),
    domFlightSearchBtns: document.querySelectorAll("[data-dom-flight-provider]"),
    domTransportSearchHint: document.getElementById("domTransportSearchHint"),
    domScreenshotPanel: document.getElementById("domScreenshotPanel"),
    domScreenshotCountText: document.getElementById("domScreenshotCountText"),
    clearDomScreenshotsBtn: document.getElementById("clearDomScreenshotsBtn"),
    domScreenshotDropzone: document.getElementById("domScreenshotDropzone"),
    domScreenshotFileInput: document.getElementById("domScreenshotFileInput"),
    selectDomScreenshotBtn: document.getElementById("selectDomScreenshotBtn"),
    domScreenshotThumbGrid: document.getElementById("domScreenshotThumbGrid"),
    analyzeDomScreenshotsBtn: document.getElementById("analyzeDomScreenshotsBtn"),
    analyzeDomScreenshotsBtnText: document.getElementById("analyzeDomScreenshotsBtnText"),
    domAiLoadingBox: document.getElementById("domAiLoadingBox"),
    domAiErrorHint: document.getElementById("domAiErrorHint"),
    domAiResultsWrap: document.getElementById("domAiResultsWrap"),
    domAiResultsSummary: document.getElementById("domAiResultsSummary"),
    domAiResultsMeta: document.getElementById("domAiResultsMeta"),
    domFlightUsedModelBadge: document.getElementById("domFlightUsedModelBadge"),
    domAiResultsToggleBtn: document.getElementById("domAiResultsToggleBtn"),
    domAiRecommendList: document.getElementById("domAiRecommendList"),
    confirmedDomTransportBox: document.getElementById("confirmedDomTransportBox"),
    confirmedDomTypeBadge: document.getElementById("confirmedDomTypeBadge"),
    confirmedDomTitleText: document.getElementById("confirmedDomTitleText"),
    confirmedDomDetail1: document.getElementById("confirmedDomDetail1"),
    confirmedDomDetail2: document.getElementById("confirmedDomDetail2"),
    confirmedDomPriceText: document.getElementById("confirmedDomPriceText"),
    confirmedDomPricePerPerson: document.getElementById("confirmedDomPricePerPerson"),
    editConfirmedDomBtn: document.getElementById("editConfirmedDomBtn"),
    clearConfirmedDomBtn: document.getElementById("clearConfirmedDomBtn"),
    domTransportConfirmForm: document.getElementById("domTransportConfirmForm"),
    domConfirmTitleLabel: document.getElementById("domConfirmTitleLabel"),
    domConfirmTitle: document.getElementById("domConfirmTitle"),
    domConfirmOutboundLabel: document.getElementById("domConfirmOutboundLabel"),
    domConfirmOutbound: document.getElementById("domConfirmOutbound"),
    domConfirmInboundGroup: document.getElementById("domConfirmInboundGroup"),
    domConfirmInboundLabel: document.getElementById("domConfirmInboundLabel"),
    domConfirmInbound: document.getElementById("domConfirmInbound"),
    domConfirmPriceLabel: document.getElementById("domConfirmPriceLabel"),
    domConfirmPrice: document.getElementById("domConfirmPrice"),
    domConfirmHint: document.getElementById("domConfirmHint"),
    cancelDomEditBtn: document.getElementById("cancelDomEditBtn"),

    hotelStatusBadge: document.getElementById("hotelStatusBadge"),
    hotelCollapsedSummary: document.getElementById("hotelCollapsedSummary"),
    hotelCollapseBtn: document.getElementById("hotelCollapseBtn"),
    hotelCardBody: document.getElementById("hotelCardBody"),
    hotelDateSummary: document.getElementById("hotelDateSummary"),
    hotelAdultsBadge: document.getElementById("hotelAdultsBadge"),
    hotelWholeStayToggle: document.getElementById("hotelWholeStayToggle"),
    hotelCityLabel: document.getElementById("hotelCityLabel"),
    hotelCity: document.getElementById("hotelCity"),
    applyHotelLocationAllBtn: document.getElementById("applyHotelLocationAllBtn"),
    aiNightAreaReason: document.getElementById("aiNightAreaReason"),
    hotelParkingPref: document.getElementById("hotelParkingPref"),
    hotelDefaultRooms: document.getElementById("hotelDefaultRooms"),
    hotelDefaultRoomsHint: document.getElementById("hotelDefaultRoomsHint"),
    applyHotelRoomsAllBtn: document.getElementById("applyHotelRoomsAllBtn"),
    hotelStayGroupBanner: document.getElementById("hotelStayGroupBanner"),
    hotelStayGroupBadge: document.getElementById("hotelStayGroupBadge"),
    hotelStayGroupDesc: document.getElementById("hotelStayGroupDesc"),
    hotelSplitStayToggle: document.getElementById("hotelSplitStayToggle"),
    hotelNightRoomsGroup: document.getElementById("hotelNightRoomsGroup"),
    hotelNightRoomsLabel: document.getElementById("hotelNightRoomsLabel"),
    hotelNightRoomsSelect: document.getElementById("hotelNightRoomsSelect"),
    hotelNightOccupancyPill: document.getElementById("hotelNightOccupancyPill"),
    hotelEmptyNotice: document.getElementById("hotelEmptyNotice"),
    hotelWorkspace: document.getElementById("hotelWorkspace"),
    hotelNightTabs: document.getElementById("hotelNightTabs"),
    activeNightTitle: document.getElementById("activeNightTitle"),
    activeNightDates: document.getElementById("activeNightDates"),
    hotelConceptInput: document.getElementById("hotelConceptInput"),
    hotelConceptTagsContainer: document.getElementById("hotelConceptTags"),
    overseasHotelSearchBtns: document.getElementById("overseasHotelSearchBtns"),
    domesticHotelSearchBtns: document.getElementById("domesticHotelSearchBtns"),
    hotelSearchBtns: document.querySelectorAll("[data-hotel-provider]"),
    aiRecommendHotelsBtn: document.getElementById("aiRecommendHotelsBtn"),
    aiRecommendHotelsBtnText: document.getElementById("aiRecommendHotelsBtnText"),
    hotelScreenshotPanel: document.getElementById("hotelScreenshotPanel"),
    hotelScreenshotPanelTitle: document.getElementById("hotelScreenshotPanelTitle"),
    hotelScreenshotCountText: document.getElementById("hotelScreenshotCountText"),
    clearHotelScreenshotsBtn: document.getElementById("clearHotelScreenshotsBtn"),
    hotelScreenshotDropzone: document.getElementById("hotelScreenshotDropzone"),
    hotelScreenshotFileInput: document.getElementById("hotelScreenshotFileInput"),
    selectHotelScreenshotBtn: document.getElementById("selectHotelScreenshotBtn"),
    hotelScreenshotThumbGrid: document.getElementById("hotelScreenshotThumbGrid"),
    analyzeHotelScreenshotsBtn: document.getElementById("analyzeHotelScreenshotsBtn"),
    analyzeHotelScreenshotsBtnText: document.getElementById("analyzeHotelScreenshotsBtnText"),
    hotelRecommendLoading: document.getElementById("hotelRecommendLoading"),
    hotelErrorHint: document.getElementById("hotelErrorHint"),
    hotelResultsWrap: document.getElementById("hotelResultsWrap"),
    hotelResultsTitle: document.getElementById("hotelResultsTitle"),
    hotelResultsSummary: document.getElementById("hotelResultsSummary"),
    hotelResultsMeta: document.getElementById("hotelResultsMeta"),
    hotelUsedModelBadge: document.getElementById("hotelUsedModelBadge"),
    hotelResultsToggleBtn: document.getElementById("hotelResultsToggleBtn"),
    hotelRecommendEmpty: document.getElementById("hotelRecommendEmpty"),
    hotelRecommendList: document.getElementById("hotelRecommendList"),
    hotelConfirmSubTitle: document.getElementById("hotelConfirmSubTitle"),
    confirmedHotelBox: document.getElementById("confirmedHotelBox"),
    confirmedHotelNightBadge: document.getElementById("confirmedHotelNightBadge"),
    confirmedHotelNameText: document.getElementById("confirmedHotelNameText"),
    confirmedHotelParkingBadge: document.getElementById("confirmedHotelParkingBadge"),
    confirmedHotelDatesText: document.getElementById("confirmedHotelDatesText"),
    confirmedHotelRatingText: document.getElementById("confirmedHotelRatingText"),
    confirmedHotelPriceText: document.getElementById("confirmedHotelPriceText"),
    confirmedHotelPricePerPerson: document.getElementById("confirmedHotelPricePerPerson"),
    confirmedHotelLink: document.getElementById("confirmedHotelLink"),
    editConfirmedHotelBtn: document.getElementById("editConfirmedHotelBtn"),
    clearConfirmedHotelBtn: document.getElementById("clearConfirmedHotelBtn"),
    hotelConfirmForm: document.getElementById("hotelConfirmForm"),
    hotelManualName: document.getElementById("hotelManualName"),
    hotelManualPriceLabel: document.getElementById("hotelManualPriceLabel"),
    hotelManualPrice: document.getElementById("hotelManualPrice"),
    hotelManualParking: document.getElementById("hotelManualParking"),
    hotelConfirmHint: document.getElementById("hotelConfirmHint"),
    cancelHotelEditBtn: document.getElementById("cancelHotelEditBtn"),

    aiItineraryToggleBtn: document.getElementById("aiItineraryToggleBtn"),
    aiItineraryChevron: document.getElementById("aiItineraryChevron"),
    aiItineraryBody: document.getElementById("aiItineraryBody"),
    aiItineraryCity: document.getElementById("aiItineraryCity"),
    aiCompanionSelect: document.getElementById("aiCompanionSelect"),
    aiTransportSelect: document.getElementById("aiTransportSelect"),
    aiLodgingMoveSelect: document.getElementById("aiLodgingMoveSelect"),
    aiLodgingSyncStatus: document.getElementById("aiLodgingSyncStatus"),
    aiStyleTags: document.querySelectorAll("[data-style]"),
    aiExtraRequest: document.getElementById("aiExtraRequest"),
    aiIncludePackingCheckbox: document.getElementById("aiIncludePackingCheckbox"),
    generateItineraryBtn: document.getElementById("generateItineraryBtn"),
    generateItineraryBtnText: document.getElementById("generateItineraryBtnText"),
    itineraryLoadingBox: document.getElementById("itineraryLoadingBox"),
    aiItineraryError: document.getElementById("aiItineraryError"),

    visualPanelToggleBtn: document.getElementById("visualPanelToggleBtn"),
    visualPanelChevron: document.getElementById("visualPanelChevron"),
    visualPanelBody: document.getElementById("visualPanelBody"),
    visualStyleBtns: document.querySelectorAll("[data-visual-style]"),
    visualRatioBtns: document.querySelectorAll("[data-visual-ratio]"),
    generateVisualBtn: document.getElementById("generateVisualBtn"),
    generateVisualBtnText: document.getElementById("generateVisualBtnText"),
    visualLoadingBox: document.getElementById("visualLoadingBox"),
    visualErrorHint: document.getElementById("visualErrorHint"),
    visualPreviewBox: document.getElementById("visualPreviewBox"),
    visualPreviewImg: document.getElementById("visualPreviewImg"),
    visualZoomBtn: document.getElementById("visualZoomBtn"),
    visualDownloadLink: document.getElementById("visualDownloadLink"),
    visualRegenerateBtn: document.getElementById("visualRegenerateBtn"),

    archiveModal: document.getElementById("archiveModal"),
    closeArchiveModalBtn: document.getElementById("closeArchiveModalBtn"),
    archiveFilterBtns: document.querySelectorAll("[data-archive-filter]"),
    exportArchiveBackupBtn: document.getElementById("exportArchiveBackupBtn"),
    importArchiveBackupBtn: document.getElementById("importArchiveBackupBtn"),
    importArchiveBackupInput: document.getElementById("importArchiveBackupInput"),
    archiveList: document.getElementById("archiveList"),

    rentalCarCard: document.getElementById("rentalCarCard"),
    rentalCarToggleBtn: document.getElementById("rentalCarToggleBtn"),
    rentalCarHeading: document.getElementById("rentalCarHeading"),
    rentalCarStatusPill: document.getElementById("rentalCarStatusPill"),
    rentalCarSubtitle: document.getElementById("rentalCarSubtitle"),
    rentalCollapsedSummary: document.getElementById("rentalCollapsedSummary"),
    rentalCarBody: document.getElementById("rentalCarBody"),
    rentalPickupInput: document.getElementById("rentalPickupInput"),
    rentalCarClassSelect: document.getElementById("rentalCarClassSelect"),
    rentalWinterGearToggle: document.getElementById("rentalWinterGearToggle"),
    rentalWinterSuggestBadge: document.getElementById("rentalWinterSuggestBadge"),
    recommendRentalBtn: document.getElementById("recommendRentalBtn"),
    recommendRentalBtnText: document.getElementById("recommendRentalBtnText"),
    recommendRentalLoading: document.getElementById("recommendRentalLoading"),
    rentalErrorHint: document.getElementById("rentalErrorHint"),
    rentalExternalLinks: document.getElementById("rentalExternalLinks"),
    rentalResultsWrap: document.getElementById("rentalResultsWrap"),
    rentalSummaryText: document.getElementById("rentalSummaryText"),
    rentalUsedModelBadge: document.getElementById("rentalUsedModelBadge"),
    rentalRecommendList: document.getElementById("rentalRecommendList"),
    confirmedRentalBox: document.getElementById("confirmedRentalBox"),
    confirmedRentalTierBadge: document.getElementById("confirmedRentalTierBadge"),
    confirmedRentalModelText: document.getElementById("confirmedRentalModelText"),
    confirmedRentalDaysText: document.getElementById("confirmedRentalDaysText"),
    confirmedRentalTipsText: document.getElementById("confirmedRentalTipsText"),
    confirmedRentalPriceText: document.getElementById("confirmedRentalPriceText"),
    confirmedRentalPricePerPerson: document.getElementById("confirmedRentalPricePerPerson"),
    confirmedRentalFuelRow: document.getElementById("confirmedRentalFuelRow"),
    confirmedRentalFuelText: document.getElementById("confirmedRentalFuelText"),
    confirmedRentalFuelType: document.getElementById("confirmedRentalFuelType"),
    toggleEditRentalFuelBtn: document.getElementById("toggleEditRentalFuelBtn"),
    confirmedRentalFuelNote: document.getElementById("confirmedRentalFuelNote"),
    confirmedRentalFuelEditWrap: document.getElementById("confirmedRentalFuelEditWrap"),
    confirmedRentalFuelInput: document.getElementById("confirmedRentalFuelInput"),
    saveRentalFuelBtn: document.getElementById("saveRentalFuelBtn"),
    cancelRentalFuelBtn: document.getElementById("cancelRentalFuelBtn"),
    confirmedRentalFuelIncludeToggle: document.getElementById("confirmedRentalFuelIncludeToggle"),
    confirmedRentalLink: document.getElementById("confirmedRentalLink"),
    clearConfirmedRentalBtn: document.getElementById("clearConfirmedRentalBtn"),

    weatherBriefingCard: document.getElementById("weatherBriefingCard"),
    weatherSourceBadge: document.getElementById("weatherSourceBadge"),
    weatherTempSummary: document.getElementById("weatherTempSummary"),
    refreshWeatherBtn: document.getElementById("refreshWeatherBtn"),
    weatherLoadingBox: document.getElementById("weatherLoadingBox"),
    weatherErrorHint: document.getElementById("weatherErrorHint"),
    weatherBriefingEmpty: document.getElementById("weatherBriefingEmpty"),
    weatherBriefingContent: document.getElementById("weatherBriefingContent"),
    weatherOverallText: document.getElementById("weatherOverallText"),
    weatherOutfitText: document.getElementById("weatherOutfitText"),
    weatherDailyStrip: document.getElementById("weatherDailyStrip"),
    addWeatherPackingBtn: document.getElementById("addWeatherPackingBtn"),
    activeDayWeatherBadge: document.getElementById("activeDayWeatherBadge"),
    itineraryUsedModelBadge: document.getElementById("itineraryUsedModelBadge"),
    openRainyPlanBBtn: document.getElementById("openRainyPlanBBtn"),
    reverifyLodgingRouteBtn: document.getElementById("reverifyLodgingRouteBtn"),

    rainyPlanBModal: document.getElementById("rainyPlanBModal"),
    closeRainyPlanBModalBtn: document.getElementById("closeRainyPlanBModalBtn"),
    rainyPlanBSubtitle: document.getElementById("rainyPlanBSubtitle"),
    rainyPlanBLoading: document.getElementById("rainyPlanBLoading"),
    rainyPlanBError: document.getElementById("rainyPlanBError"),
    rainyPlanBComparisonWrap: document.getElementById("rainyPlanBComparisonWrap"),
    rainyPlanBReason: document.getElementById("rainyPlanBReason"),
    rainyPlanBUsedModelBadge: document.getElementById("rainyPlanBUsedModelBadge"),
    rainyOriginalList: document.getElementById("rainyOriginalList"),
    rainyPlanBList: document.getElementById("rainyPlanBList"),
    cancelRainyPlanBBtn: document.getElementById("cancelRainyPlanBBtn"),
    applyRainyPlanBBtn: document.getElementById("applyRainyPlanBBtn"),

    saveTripModal: document.getElementById("saveTripModal"),
    saveTripModalTitle: document.getElementById("saveTripModalTitle"),
    closeSaveTripModalBtn: document.getElementById("closeSaveTripModalBtn"),
    saveTripForm: document.getElementById("saveTripForm"),
    saveTripNameInput: document.getElementById("saveTripNameInput"),
    saveTripModeHint: document.getElementById("saveTripModeHint"),
    saveTripErrorHint: document.getElementById("saveTripErrorHint"),
    cancelSaveTripBtn: document.getElementById("cancelSaveTripBtn"),
    saveAsCopyBtn: document.getElementById("saveAsCopyBtn"),
    confirmSaveTripBtn: document.getElementById("confirmSaveTripBtn"),

    visualLightboxModal: document.getElementById("visualLightboxModal"),
    closeLightboxBtn: document.getElementById("closeLightboxBtn"),
    lightboxImg: document.getElementById("lightboxImg"),

    openCourseMapBtn: document.getElementById("openCourseMapBtn"),
    courseMapModal: document.getElementById("courseMapModal"),
    closeCourseMapModalBtn: document.getElementById("closeCourseMapModalBtn"),
    courseMapStatusText: document.getElementById("courseMapStatusText"),
    courseMapFilters: document.getElementById("courseMapFilters"),
    courseMapCanvas: document.getElementById("courseMapCanvas"),
    courseMapPlaceChips: document.getElementById("courseMapPlaceChips"),
    courseMapErrorHint: document.getElementById("courseMapErrorHint"),
    courseMapRouteButtons: document.getElementById("courseMapRouteButtons"),
    downloadMyMapsCsvBtn: document.getElementById("downloadMyMapsCsvBtn"),

    dayTabs: document.getElementById("dayTabs"),
    activeDaySubtitle: document.getElementById("activeDaySubtitle"),
    dayScheduleCount: document.getElementById("dayScheduleCount"),
    scheduleForm: document.getElementById("scheduleForm"),
    toggleScheduleFormBtn: document.getElementById("toggleScheduleFormBtn"),
    scheduleTime: document.getElementById("scheduleTime"),
    schedulePlace: document.getElementById("schedulePlace"),
    schedulePaymentType: document.getElementById("schedulePaymentType"),
    scheduleCashCost: document.getElementById("scheduleCashCost"),
    scheduleAdmissionCost: document.getElementById("scheduleAdmissionCost"),
    scheduleMemo: document.getElementById("scheduleMemo"),
    scheduleErrorHint: document.getElementById("scheduleErrorHint"),
    scheduleList: document.getElementById("scheduleList"),

    checklistForm: document.getElementById("checklistForm"),
    dedupeChecklistBtn: document.getElementById("dedupeChecklistBtn"),
    checklistCollapseBtn: document.getElementById("checklistCollapseBtn"),
    checklistCardBody: document.getElementById("checklistCardBody"),
    checklistInput: document.getElementById("checklistInput"),
    checklistItems: document.getElementById("checklistItems"),
    checklistProgressText: document.getElementById("checklistProgressText"),
    checklistProgressBar: document.getElementById("checklistProgressBar"),

    expenseForm: document.getElementById("expenseForm"),
    expenseFilterBtns: document.querySelectorAll("[data-expense-filter]"),
    expenseCategory: document.getElementById("expenseCategory"),
    expensePaymentMethod: document.getElementById("expensePaymentMethod"),
    expenseCurrency: document.getElementById("expenseCurrency"),
    expenseTitle: document.getElementById("expenseTitle"),
    expenseAmount: document.getElementById("expenseAmount"),
    expenseErrorHint: document.getElementById("expenseErrorHint"),
    expenseList: document.getElementById("expenseList"),
    expenseSummaryLabel: document.getElementById("expenseSummaryLabel"),
    expenseTotal: document.getElementById("expenseTotal"),
    expenseTotalSub: document.getElementById("expenseTotalSub"),
    expensePerPersonRow: document.getElementById("expensePerPersonRow"),
    expensePerPersonLabel: document.getElementById("expensePerPersonLabel"),
    expensePerPersonAmount: document.getElementById("expensePerPersonAmount"),
    expenseCategoryBreakdown: document.getElementById("expenseCategoryBreakdown"),
    expenseCount: document.getElementById("expenseCount"),
    expenseModeTotalBtn: document.getElementById("expenseModeTotalBtn"),
    expenseModePerPersonBtn: document.getElementById("expenseModePerPersonBtn"),
    expenseSplitRatioText: document.getElementById("expenseSplitRatioText"),
    refreshMealExpensesBtn: document.getElementById("refreshMealExpensesBtn"),
    clearMealExpensesBtn: document.getElementById("clearMealExpensesBtn"),
    refreshAdmissionExpensesBtn: document.getElementById("refreshAdmissionExpensesBtn"),
    clearAdmissionExpensesBtn: document.getElementById("clearAdmissionExpensesBtn"),
    exchangeRateBar: document.getElementById("exchangeRateBar"),
    exchangeRateToggleBtn: document.getElementById("exchangeRateToggleBtn"),
    exchangeRateToggleChevron: document.getElementById("exchangeRateToggleChevron"),
    exchangeRateBody: document.getElementById("exchangeRateBody"),
    rateJpyInput: document.getElementById("rateJpyInput"),
    rateUsdInput: document.getElementById("rateUsdInput"),
    rateEurInput: document.getElementById("rateEurInput"),
    rateTwdInput: document.getElementById("rateTwdInput"),
    rateVndInput: document.getElementById("rateVndInput"),
    rateThbInput: document.getElementById("rateThbInput"),
    fetchExchangeRateBtn: document.getElementById("fetchExchangeRateBtn"),
    exchangeRateStatusText: document.getElementById("exchangeRateStatusText"),
    cashCalculatorBox: document.getElementById("cashCalculatorBox"),
    cashCalcTitle: document.getElementById("cashCalcTitle"),
    cashCalcTargetCurrency: document.getElementById("cashCalcTargetCurrency"),
    cashCalcTotalKRW: document.getElementById("cashCalcTotalKRW"),
    cashCalcPerPersonSub: document.getElementById("cashCalcPerPersonSub"),
    cashCalcForeignAmount: document.getElementById("cashCalcForeignAmount"),
    cashOnlySumText: document.getElementById("cashOnlySumText"),
    cashPreferredSumText: document.getElementById("cashPreferredSumText"),
    cashManualSumText: document.getElementById("cashManualSumText"),
    cashBufferCheckbox: document.getElementById("cashBufferCheckbox"),
    cashBufferAmountText: document.getElementById("cashBufferAmountText"),

    editModal: document.getElementById("editModal"),
    editScheduleForm: document.getElementById("editScheduleForm"),
    editScheduleTime: document.getElementById("editScheduleTime"),
    editSchedulePlace: document.getElementById("editSchedulePlace"),
    editScheduleMemo: document.getElementById("editScheduleMemo"),
    editSchedulePaymentType: document.getElementById("editSchedulePaymentType"),
    editScheduleCashCost: document.getElementById("editScheduleCashCost"),
    editScheduleAdmissionCost: document.getElementById("editScheduleAdmissionCost"),
    editErrorHint: document.getElementById("editErrorHint"),
    closeEditModalBtn: document.getElementById("closeEditModalBtn"),
    cancelEditBtn: document.getElementById("cancelEditBtn"),

    appLockModal: document.getElementById("appLockModal"),
    appLockForm: document.getElementById("appLockForm"),
    appLockPasswordInput: document.getElementById("appLockPasswordInput"),
    appLockError: document.getElementById("appLockError"),
    appLockSubmitBtn: document.getElementById("appLockSubmitBtn"),
  };

  function getStoredAuthToken() {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setStoredAuthToken(token) {
    try {
      if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
      else localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function openAppLockModal(errorMsg = "") {
    if (!el.appLockModal) return;
    el.appLockModal.hidden = false;
    if (errorMsg) {
      showHint(el.appLockError, errorMsg);
    } else {
      showHint(el.appLockError, "");
    }
    setTimeout(() => {
      el.appLockPasswordInput?.focus();
    }, 30);
  }

  function closeAppLockModal() {
    if (!el.appLockModal) return;
    el.appLockModal.hidden = true;
    showHint(el.appLockError, "");
    if (el.appLockPasswordInput) el.appLockPasswordInput.value = "";
  }

  function buildApiAuthHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const token = getStoredAuthToken();
    if (token) {
      if (!headers["x-app-auth-token"]) headers["x-app-auth-token"] = token;
      if (!headers.Authorization && !headers.authorization) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
    return headers;
  }

  const nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  if (nativeFetch) {
    window.fetch = async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : (input && input.url) || "";
      const isApiCall = urlStr.startsWith("/api/") || urlStr.includes("/api/");
      if (!isApiCall) {
        return nativeFetch(input, init);
      }
      const token = getStoredAuthToken();
      const headers = new Headers(init.headers || (typeof input === "object" && input.headers) || undefined);
      if (token) {
        if (!headers.has("x-app-auth-token")) headers.set("x-app-auth-token", token);
        if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
      }
      const response = await nativeFetch(input, { ...init, headers });
      if (response.status === 401 && !urlStr.includes("/api/verify-password")) {
        initialCloudSyncDone = false;
        setStoredAuthToken("");
        setCloudSyncStatus("locked", "🔒 인증 필요", "사이트 비밀번호 인증이 필요합니다.");
        openAppLockModal("비밀번호 인증이 필요합니다. 입장 비밀번호를 입력해 주세요.");
      }
      return response;
    };
  }

  let cloudSyncTimer = null;
  let isApplyingCloudSync = false;
  let hasLocalEditSinceLoad = false;
  let initialCloudSyncDone = false;

  function isDeviceLocalKey(key) {
    return (
      key === AUTH_TOKEN_KEY ||
      key === LOCAL_UPDATED_AT_KEY ||
      key === SYNC_ROOM_ID_KEY ||
      key === SYNC_ROOM_PW_KEY
    );
  }

  function getSyncRoomId() {
    try {
      const raw = String(localStorage.getItem(SYNC_ROOM_ID_KEY) || "").trim();
      return raw ? raw.slice(0, 50) : "default";
    } catch {
      return "default";
    }
  }

  function setSyncRoomId(roomId) {
    try {
      const clean = String(roomId || "").trim().slice(0, 50) || "default";
      localStorage.setItem(SYNC_ROOM_ID_KEY, clean);
    } catch {
      // ignore storage errors
    }
  }

  function getSyncRoomPassword() {
    try {
      return localStorage.getItem(SYNC_ROOM_PW_KEY) || "";
    } catch {
      return "";
    }
  }

  function setSyncRoomPassword(pw) {
    try {
      localStorage.setItem(SYNC_ROOM_PW_KEY, String(pw || ""));
    } catch {
      // ignore storage errors
    }
  }

  function renderRoomLabel() {
    const roomId = getSyncRoomId();
    if (el.currentRoomLabel) {
      el.currentRoomLabel.textContent = roomId;
    }
    if (el.roomChangeTargetLabel) {
      el.roomChangeTargetLabel.textContent = roomId;
    }
  }

  function getLocalUpdatedAt() {
    try {
      return localStorage.getItem(LOCAL_UPDATED_AT_KEY) || "";
    } catch {
      return "";
    }
  }

  function setLocalUpdatedAt(isoStr) {
    try {
      if (isoStr) localStorage.setItem(LOCAL_UPDATED_AT_KEY, isoStr);
      else localStorage.removeItem(LOCAL_UPDATED_AT_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function setCloudSyncStatus(statusType, text, detailTitle = "") {
    if (!el.cloudSyncStatus) return;
    el.cloudSyncStatus.classList.remove("is-synced", "is-syncing", "is-offline", "is-locked");
    if (statusType === "synced") el.cloudSyncStatus.classList.add("is-synced");
    else if (statusType === "syncing") el.cloudSyncStatus.classList.add("is-syncing");
    else if (statusType === "offline") el.cloudSyncStatus.classList.add("is-offline");
    else if (statusType === "locked") el.cloudSyncStatus.classList.add("is-locked");
    el.cloudSyncStatus.textContent = text;
    if (detailTitle) {
      el.cloudSyncStatus.title = detailTitle;
    } else {
      el.cloudSyncStatus.removeAttribute("title");
    }
  }

  function isCurrentBrowserEmpty() {
    if (Array.isArray(archiveTrips) && archiveTrips.length > 0) return false;
    const hasSchedules = Object.values(state.schedulesByDay || {}).some((arr) => Array.isArray(arr) && arr.length > 0);
    if (
      (state.title && state.title.trim()) ||
      state.startDate ||
      state.endDate ||
      hasSchedules ||
      (state.checklist && state.checklist.length > 0) ||
      (state.expenses && state.expenses.length > 0) ||
      state.flight?.confirmed ||
      state.domesticTransport?.confirmed ||
      state.rentalCar?.confirmed ||
      Object.keys(state.hotels?.confirmedByKey || {}).length > 0
    ) {
      return false;
    }
    return true;
  }

  function buildCloudStoragePayload() {
    const storage = {};
    try {
      Object.keys(localStorage).forEach((key) => {
        if (isDeviceLocalKey(key)) return;
        const val = localStorage.getItem(key);
        if (val !== null) storage[key] = val;
      });
    } catch {
      // ignore
    }
    return {
      version: 2,
      updatedAt: getLocalUpdatedAt() || new Date().toISOString(),
      storage,
    };
  }

  function clearTripLocalStorageKeys() {
    Object.keys(localStorage).forEach((key) => {
      if (!isDeviceLocalKey(key)) {
        localStorage.removeItem(key);
      }
    });
  }

  function applyCloudStoragePayload(payload, serverUpdatedAt) {
    if (!payload || typeof payload !== "object") return false;
    const storageMap =
      payload.storage && typeof payload.storage === "object" && !Array.isArray(payload.storage)
        ? payload.storage
        : null;
    if (!storageMap) return false;

    isApplyingCloudSync = true;
    clearTimeout(cloudSyncTimer);
    try {
      clearTripLocalStorageKeys();

      Object.entries(storageMap).forEach(([key, val]) => {
        if (!key || isDeviceLocalKey(key) || val === null || val === undefined) return;
        const strVal = typeof val === "string" ? val : JSON.stringify(val);
        try {
          localStorage.setItem(key, strVal);
        } catch {
          try {
            const obj = JSON.parse(strVal);
            if (Array.isArray(obj)) {
              const slim = obj.map((t) =>
                t?.snapshot?.visual?.imageDataUrl
                  ? { ...t, snapshot: { ...t.snapshot, visual: { ...t.snapshot.visual, imageDataUrl: "" } } }
                  : t
              );
              localStorage.setItem(key, JSON.stringify(slim));
            } else if (obj?.visual?.imageDataUrl) {
              obj.visual.imageDataUrl = "";
              localStorage.setItem(key, JSON.stringify(obj));
            }
          } catch {
            // ignore unrecoverable single-key quota error
          }
        }
      });

      setLocalUpdatedAt(serverUpdatedAt || payload.updatedAt || new Date().toISOString());
      currentMode = loadActiveMode();
      archiveTrips = loadArchiveTrips();
      state = loadState(currentMode);
      hasLocalEditSinceLoad = false;
      resetTransientUiState();
      renderAll();
      renderArchiveList();
      return true;
    } finally {
      isApplyingCloudSync = false;
    }
  }

  function openRoomSyncModal(errorMsg = "") {
    if (!el.roomSyncModal) return;
    renderRoomLabel();
    if (el.roomIdInput) el.roomIdInput.value = getSyncRoomId();
    if (el.roomPasswordInput) el.roomPasswordInput.value = getSyncRoomPassword();
    if (el.newRoomPasswordInput) el.newRoomPasswordInput.value = "";
    showHint(el.roomModalHint, errorMsg);
    showHint(el.roomPasswordChangeHint, "");
    el.roomSyncModal.hidden = false;
    setTimeout(() => {
      el.roomIdInput?.focus();
    }, 30);
  }

  function closeRoomSyncModal() {
    if (!el.roomSyncModal) return;
    el.roomSyncModal.hidden = true;
    showHint(el.roomModalHint, "");
    showHint(el.roomPasswordChangeHint, "");
  }

  async function pullFromCloud({ manual = false } = {}) {
    if (window.location.protocol === "file:") {
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장");
      return;
    }
    const roomId = getSyncRoomId();
    const roomPw = getSyncRoomPassword();
    renderRoomLabel();
    if (manual && el.cloudPullBtn) {
      el.cloudPullBtn.disabled = true;
    }
    setCloudSyncStatus("syncing", "☁️ 동기화 중...");
    try {
      const res = await fetch(`/api/cloud-sync?roomId=${encodeURIComponent(roomId)}`, {
        headers: buildApiAuthHeaders({
          "x-room-password": roomPw,
        }),
      });
      if (res.status === 401) {
        initialCloudSyncDone = false;
        setCloudSyncStatus("locked", "🔒 인증 필요", "사이트 비밀번호 인증이 필요합니다.");
        return;
      }
      const data = await res.json();
      if (res.status === 403 || data.code === "ROOM_AUTH_FAILED") {
        setCloudSyncStatus("locked", "🔒 방 잠금 오류", data.message || "방 비밀번호가 일치하지 않습니다.");
        if (manual) {
          openRoomSyncModal("방 비밀번호가 필요하거나 일치하지 않습니다.");
        }
        return;
      }
      if (!res.ok) {
        throw new Error(data.message || data.error || "클라우드 동기화 조회 실패");
      }
      if (!data.configured) {
        const msg = data.message || data.error || "Supabase가 설정되어 있지 않습니다.";
        setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장", msg);
        if (manual) showToast(msg);
        return;
      }

      if (!data.payload || data.isNewRoom) {
        setCloudSyncStatus("synced", "☁️ 클라우드 동기화됨");
        if (manual) showToast(`'${roomId}' 방에 아직 저장된 일정이 없습니다.`);
        return;
      }

      const cloudTime = Date.parse(data.updated_at || data.payload?.updatedAt || "") || 0;
      const localTime = Date.parse(getLocalUpdatedAt() || "") || 0;
      const shouldApply = manual || (cloudTime > localTime) || (!localTime && isCurrentBrowserEmpty());

      if (shouldApply) {
        const applied = applyCloudStoragePayload(data.payload, data.updated_at);
        if (applied) {
          setCloudSyncStatus("synced", "☁️ 클라우드 동기화됨");
          showToast(manual ? `'${roomId}' 방의 최신 일정을 불러왔습니다!` : `'${roomId}' 방에서 최신 일정을 동기화했습니다.`);
          return;
        }
      }

      setCloudSyncStatus("synced", "☁️ 클라우드 동기화됨");
      if (manual) showToast("이미 최신 상태입니다.");
    } catch (err) {
      const reason = err?.message || "클라우드 서버에 연결할 수 없습니다.";
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장", reason);
      if (manual) showToast(`클라우드 연결 실패: ${reason}`);
    } finally {
      if (manual && el.cloudPullBtn) {
        el.cloudPullBtn.disabled = false;
      }
    }
  }

  async function pushToCloud({ targetRoomId = null, targetPassword = null, newPassword = undefined } = {}) {
    if (window.__isRestoring || isApplyingCloudSync || window.location.protocol === "file:") return { ok: false };
    const roomId = targetRoomId || getSyncRoomId();
    const roomPw = targetPassword !== null ? targetPassword : getSyncRoomPassword();
    setCloudSyncStatus("syncing", "☁️ 동기화 중...");
    try {
      const baseHeaders = {
        "Content-Type": "application/json",
        "x-room-password": roomPw,
      };
      if (newPassword !== undefined) {
        baseHeaders["x-new-room-password"] = String(newPassword || "");
      }
      const res = await fetch("/api/cloud-sync", {
        method: "POST",
        headers: buildApiAuthHeaders(baseHeaders),
        body: JSON.stringify({
          roomId,
          payload: buildCloudStoragePayload(),
        }),
      });
      if (res.status === 401) {
        initialCloudSyncDone = false;
        setCloudSyncStatus("locked", "🔒 인증 필요", "사이트 비밀번호 인증이 필요합니다.");
        return { ok: false, status: 401 };
      }
      const data = await res.json();
      if (res.status === 403 || data.code === "ROOM_AUTH_FAILED") {
        setCloudSyncStatus("locked", "🔒 방 잠금 오류", data.message || "방 비밀번호가 일치하지 않습니다.");
        return { ok: false, status: 403, data };
      }
      if (!res.ok) {
        throw new Error(data.message || data.error || "클라우드 업로드 실패");
      }
      if (!data.ok || !data.configured) {
        const msg = data.message || data.error || "로컬 모드로 동작 중입니다.";
        setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장", msg);
        return { ok: false, data };
      }
      if (data.updated_at) {
        setLocalUpdatedAt(data.updated_at);
      }
      hasLocalEditSinceLoad = false;
      setCloudSyncStatus("synced", "☁️ 클라우드 동기화됨");
      return { ok: true, data };
    } catch (err) {
      const reason = err?.message || "클라우드 서버에 연결할 수 없습니다.";
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장", reason);
      return { ok: false, error: reason };
    }
  }

  function scheduleCloudSync() {
    if (window.__isRestoring || isApplyingCloudSync) return;
    if (window.location.protocol === "file:") {
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장");
      return;
    }
    setCloudSyncStatus("syncing", "☁️ 동기화 중...");
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      pushToCloud();
    }, 2500);
  }

  async function checkAppAuthLock() {
    if (window.location.protocol === "file:") {
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장");
      return;
    }
    try {
      const res = await fetch("/api/auth-status", {
        headers: buildApiAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.lockEnabled && !data.authenticated) {
        initialCloudSyncDone = false;
        setStoredAuthToken("");
        setCloudSyncStatus("locked", "🔒 인증 대기", "사이트 비밀번호 입력 대기 중");
        openAppLockModal();
      } else {
        closeAppLockModal();
        if (!initialCloudSyncDone) {
          initialCloudSyncDone = true;
          pullFromCloud({ manual: false });
        }
      }
    } catch {
      setCloudSyncStatus("offline", "⚠️ 오프라인/로컬 저장");
    }
  }

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  function normalizeLoadedState(parsed, mode = "overseas") {
    const safeMode = mode === "domestic" ? "domestic" : "overseas";
    if (!parsed || typeof parsed !== "object") return defaultState(safeMode);

    const rawFlight = parsed.flight && typeof parsed.flight === "object" ? parsed.flight : {};
    const parsedPrice =
      rawFlight.price !== null && rawFlight.price !== undefined && rawFlight.price !== "" && !Number.isNaN(Number(rawFlight.price))
        ? Math.round(Number(rawFlight.price))
        : null;

    const parsedAdults = Math.max(1, Math.min(8, Math.round(Number(parsed.adults) || 1)));

    const validStart = parseLocalDate(parsed.startDate) ? parsed.startDate : "";
    const validEnd = parseLocalDate(parsed.endDate) ? parsed.endDate : "";
    let nextDayWorkday = Boolean(parsed.nextDayWorkday);
    const nextDayWorkdayManual = Boolean(parsed.nextDayWorkdayManual);
    if (validEnd && parsed.nextDayWorkday === undefined) {
      const info = analyzeNextDay(validEnd);
      nextDayWorkday = Boolean(info && info.isWorkday);
    }

    const rawDom = parsed.domesticTransport && typeof parsed.domesticTransport === "object" ? parsed.domesticTransport : {};
    const parsedDomPrice =
      rawDom.price !== null && rawDom.price !== undefined && rawDom.price !== "" && !Number.isNaN(Number(rawDom.price))
        ? Math.round(Number(rawDom.price))
        : null;

    const rawAiItinerary = parsed.aiItinerary && typeof parsed.aiItinerary === "object" ? parsed.aiItinerary : {};
    const rawHotels = parsed.hotels && typeof parsed.hotels === "object" ? parsed.hotels : {};
    const rawVisual = parsed.visual && typeof parsed.visual === "object" ? parsed.visual : {};

    return {
      mode: parsed.mode === "domestic" ? "domestic" : safeMode,
      currentSavedTripId: typeof parsed.currentSavedTripId === "string" && parsed.currentSavedTripId ? parsed.currentSavedTripId : null,
      currentSavedTripName: typeof parsed.currentSavedTripName === "string" ? parsed.currentSavedTripName : "",
      title: typeof parsed.title === "string" ? parsed.title : "",
      startDate: validStart,
      endDate: validEnd,
      adults: parsedAdults,
      nextDayWorkday,
      nextDayWorkdayManual,
      activeDay: Number.isInteger(parsed.activeDay) && parsed.activeDay >= 1 ? parsed.activeDay : 1,
      flight: {
        departure: typeof rawFlight.departure === "string" ? rawFlight.departure : "ICN - 인천 (대한민국)",
        arrival: typeof rawFlight.arrival === "string" ? rawFlight.arrival : "",
        confirmed: Boolean(rawFlight.confirmed),
        airline: typeof rawFlight.airline === "string" ? rawFlight.airline : "",
        outboundTime: typeof rawFlight.outboundTime === "string" ? rawFlight.outboundTime : "",
        inboundTime: typeof rawFlight.inboundTime === "string" ? rawFlight.inboundTime : "",
        price: parsedPrice,
        googleFlightsUrl: typeof rawFlight.googleFlightsUrl === "string" ? rawFlight.googleFlightsUrl : "",
        aiResult: rawFlight.aiResult && typeof rawFlight.aiResult === "object" ? rawFlight.aiResult : null,
      },
      domesticTransport: {
        tab: ["car", "train", "bus", "domestic_flight"].includes(rawDom.tab) ? rawDom.tab : "car",
        carSubMode: rawDom.carSubMode === "rental" ? "rental" : "own",
        carOrigin: typeof rawDom.carOrigin === "string" ? rawDom.carOrigin : "",
        carDest: typeof rawDom.carDest === "string" ? rawDom.carDest : "",
        trainOrigin: typeof rawDom.trainOrigin === "string" ? rawDom.trainOrigin : "",
        trainDest: typeof rawDom.trainDest === "string" ? rawDom.trainDest : "",
        busOrigin: typeof rawDom.busOrigin === "string" ? rawDom.busOrigin : "",
        busDest: typeof rawDom.busDest === "string" ? rawDom.busDest : "",
        flightOrigin: typeof rawDom.flightOrigin === "string" ? rawDom.flightOrigin : "GMP - 서울 김포",
        flightDest: typeof rawDom.flightDest === "string" ? rawDom.flightDest : "CJU - 제주",
        confirmed: Boolean(rawDom.confirmed),
        confirmedTab: ["car", "train", "bus", "domestic_flight"].includes(rawDom.confirmedTab) ? rawDom.confirmedTab : "car",
        title: typeof rawDom.title === "string" ? rawDom.title : "",
        outbound: typeof rawDom.outbound === "string" ? rawDom.outbound : "",
        inbound: typeof rawDom.inbound === "string" ? rawDom.inbound : "",
        price: parsedDomPrice,
        aiResult: rawDom.aiResult && typeof rawDom.aiResult === "object" ? rawDom.aiResult : null,
      },
      aiItinerary: {
        city: typeof rawAiItinerary.city === "string" ? rawAiItinerary.city : "",
        styles: Array.isArray(rawAiItinerary.styles) && rawAiItinerary.styles.length > 0
          ? rawAiItinerary.styles
          : ["맛집·카페", "핵심 관광지"],
        companionType: typeof rawAiItinerary.companionType === "string" ? rawAiItinerary.companionType : (parsedAdults === 1 ? "혼자 여행" : "커플"),
        transport: typeof rawAiItinerary.transport === "string" ? rawAiItinerary.transport : "대중교통·도보",
        lodgingMoveStyle: ["auto", "single_base", "move_by_zone"].includes(rawAiItinerary.lodgingMoveStyle)
          ? rawAiItinerary.lodgingMoveStyle
          : "auto",
        extraRequest: typeof rawAiItinerary.extraRequest === "string" ? rawAiItinerary.extraRequest : "",
        includePacking: rawAiItinerary.includePacking !== undefined ? Boolean(rawAiItinerary.includePacking) : true,
        usedModel: typeof rawAiItinerary.usedModel === "string" ? rawAiItinerary.usedModel : "",
      },
      hotels: {
        city: typeof rawHotels.city === "string" ? rawHotels.city : "",
        parkingPref: ["any", "required", "free_first"].includes(rawHotels.parkingPref) ? rawHotels.parkingPref : "any",
        defaultRoomCount: (() => {
          const rawDef = rawHotels.defaultRoomCount ?? rawHotels.defaultRooms;
          return Number.isInteger(Number(rawDef)) && Number(rawDef) >= 1 && Number(rawDef) <= 4
            ? Number(rawDef)
            : null;
        })(),
        defaultRoomsManual: Boolean(rawHotels.defaultRoomsManual),
        wholeStayMode: Boolean(rawHotels.wholeStayMode),
        splitConsecutiveStay: Boolean(rawHotels.splitConsecutiveStay),
        activeNightKey: typeof rawHotels.activeNightKey === "string" ? rawHotels.activeNightKey : "1",
        locationsByKey: rawHotels.locationsByKey && typeof rawHotels.locationsByKey === "object" ? rawHotels.locationsByKey : {},
        recommendedReasonsByKey:
          rawHotels.recommendedReasonsByKey && typeof rawHotels.recommendedReasonsByKey === "object"
            ? rawHotels.recommendedReasonsByKey
            : {},
        roomsByKey: rawHotels.roomsByKey && typeof rawHotels.roomsByKey === "object" ? rawHotels.roomsByKey : {},
        conceptsByKey: rawHotels.conceptsByKey && typeof rawHotels.conceptsByKey === "object" ? rawHotels.conceptsByKey : {},
        recommendationsByKey:
          rawHotels.recommendationsByKey && typeof rawHotels.recommendationsByKey === "object"
            ? rawHotels.recommendationsByKey
            : {},
        confirmedByKey: rawHotels.confirmedByKey && typeof rawHotels.confirmedByKey === "object" ? rawHotels.confirmedByKey : {},
      },
      visual: {
        imageUrl: typeof rawVisual.imageUrl === "string" ? rawVisual.imageUrl : "",
        imageDataUrl: typeof rawVisual.imageDataUrl === "string" ? rawVisual.imageDataUrl : "",
        style: ["map", "infographic", "poster"].includes(rawVisual.style) ? rawVisual.style : "map",
        aspectRatio: rawVisual.aspectRatio === "16:9" ? "16:9" : "3:4",
        createdAt: typeof rawVisual.createdAt === "string" ? rawVisual.createdAt : "",
      },
      weather: (() => {
        const rawW = parsed.weather && typeof parsed.weather === "object" ? parsed.weather : {};
        return {
          key: typeof rawW.key === "string" ? rawW.key : "",
          city: typeof rawW.city === "string" ? rawW.city : "",
          forecastType: typeof rawW.forecastType === "string" ? rawW.forecastType : "",
          tempMinOverall: typeof rawW.tempMinOverall === "number" ? rawW.tempMinOverall : null,
          tempMaxOverall: typeof rawW.tempMaxOverall === "number" ? rawW.tempMaxOverall : null,
          coords:
            rawW.coords &&
            typeof rawW.coords === "object" &&
            Number.isFinite(Number(rawW.coords.lat)) &&
            Number.isFinite(Number(rawW.coords.lng))
              ? { lat: Number(rawW.coords.lat), lng: Number(rawW.coords.lng) }
              : null,
          overallSummary: typeof rawW.overallSummary === "string" ? rawW.overallSummary : "",
          outfitGuide: typeof rawW.outfitGuide === "string" ? rawW.outfitGuide : "",
          weatherPackingList: Array.isArray(rawW.weatherPackingList) ? rawW.weatherPackingList : [],
          daily: Array.isArray(rawW.daily) ? rawW.daily : [],
        };
      })(),
      rentalCar: (() => {
        const rawR = parsed.rentalCar && typeof parsed.rentalCar === "object" ? parsed.rentalCar : {};
        const sanitizeModel = (val) => String(val || "").replace(/^예\s*:\s*/i, "").trim();
        const recs = Array.isArray(rawR.recommendations)
          ? rawR.recommendations.map((rec) =>
              rec && typeof rec === "object"
                ? { ...rec, carModelExample: sanitizeModel(rec.carModelExample) }
                : rec
            )
          : [];
        const conf =
          rawR.confirmed && typeof rawR.confirmed === "object"
            ? {
                ...rawR.confirmed,
                carModelExample: sanitizeModel(rawR.confirmed.carModelExample) || "렌트카",
              }
            : null;
        return {
          expanded: Boolean(rawR.expanded),
          pickupPoint: typeof rawR.pickupPoint === "string" ? rawR.pickupPoint : "",
          carClassPref: typeof rawR.carClassPref === "string" ? rawR.carClassPref : "전체 추천",
          winterGear: Boolean(rawR.winterGear),
          winterGearManual: Boolean(rawR.winterGearManual),
          summary: typeof rawR.summary === "string" ? rawR.summary : "",
          usedModel: typeof rawR.usedModel === "string" ? rawR.usedModel : "",
          rentalDays: Number(rawR.rentalDays) || 1,
          platformLinks: Array.isArray(rawR.platformLinks) ? rawR.platformLinks : [],
          linksDirty: Boolean(rawR.linksDirty),
          recommendations: recs,
          confirmed: conf,
        };
      })(),
      schedulesByDay: parsed.schedulesByDay && typeof parsed.schedulesByDay === "object" ? parsed.schedulesByDay : {},
      checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      expenseSplitMode: parsed.expenseSplitMode === "per_person" ? "per_person" : "total",
      exchangeRates: {
        ...DEFAULT_EXCHANGE_RATES,
        ...(parsed.exchangeRates && typeof parsed.exchangeRates === "object" ? parsed.exchangeRates : {}),
      },
      exchangeRatesUpdatedAt: typeof parsed.exchangeRatesUpdatedAt === "string" ? parsed.exchangeRatesUpdatedAt : "",
      exchangeRatesExpanded: parsed.exchangeRatesExpanded !== undefined ? Boolean(parsed.exchangeRatesExpanded) : safeMode !== "domestic",
      cashTargetCurrency: ["JPY", "USD", "EUR", "TWD", "VND", "THB"].includes(parsed.cashTargetCurrency)
        ? parsed.cashTargetCurrency
        : "JPY",
      cashTargetCurrencyManual: Boolean(parsed.cashTargetCurrencyManual),
      includeCashBuffer: parsed.includeCashBuffer !== undefined ? Boolean(parsed.includeCashBuffer) : true,
      flightCollapsed: Boolean(parsed.flightCollapsed),
      domTransportCollapsed: Boolean(parsed.domTransportCollapsed),
      hotelCollapsed: Boolean(parsed.hotelCollapsed),
      checklistCollapsed: Boolean(parsed.checklistCollapsed),
    };
  }

  function loadState(mode = currentMode) {
    const safeMode = mode === "domestic" ? "domestic" : "overseas";
    try {
      let raw = localStorage.getItem(getDraftStorageKey(safeMode));
      if (!raw) {
        // 이전 버전 키 자동 마이그레이션
        raw = localStorage.getItem(`${STORAGE_KEY}_${safeMode}`);
      }
      if (!raw && safeMode === "overseas") {
        raw = localStorage.getItem(STORAGE_KEY);
      }
      if (!raw) return defaultState(safeMode);
      const parsed = JSON.parse(raw);
      return normalizeLoadedState(parsed, safeMode);
    } catch {
      return defaultState(safeMode);
    }
  }

  function cloneTripSnapshot(srcState) {
    return JSON.parse(JSON.stringify(srcState));
  }

  function saveState() {
    if (window.__isRestoring) return;
    try {
      state.mode = currentMode;
      localStorage.setItem(ACTIVE_MODE_KEY, currentMode);
      try {
        localStorage.setItem(getDraftStorageKey(currentMode), JSON.stringify(state));
      } catch {
        // Base64 이미지가 커서 용량을 넘길 경우 텍스트 일정 데이터는 유지되도록 이미지 DataURL만 제외 후 저장
        const slimState = cloneTripSnapshot(state);
        if (slimState.visual) slimState.visual.imageDataUrl = "";
        localStorage.setItem(getDraftStorageKey(currentMode), JSON.stringify(slimState));
      }

      // 보관함에서 불러온 일정을 편집 중이면 보관함에도 실시간 자동 동기화
      if (state.currentSavedTripId) {
        const idx = archiveTrips.findIndex((t) => t.id === state.currentSavedTripId);
        if (idx >= 0) {
          archiveTrips[idx] = {
            ...archiveTrips[idx],
            name: state.currentSavedTripName || archiveTrips[idx].name,
            mode: currentMode,
            updatedAt: new Date().toISOString(),
            snapshot: cloneTripSnapshot(state),
          };
          // saveArchiveTrips가 내부에서 cloudSync를 재예약하므로 중복 방지를 위해 여기서는 플래그 유지
          saveArchiveTrips();
        }
      }

      if (!isApplyingCloudSync) {
        hasLocalEditSinceLoad = true;
        setLocalUpdatedAt(new Date().toISOString());
        scheduleCloudSync();
      }

      el.saveStatus.classList.add("is-saving");
      el.saveStatusText.textContent = "저장됨";
      clearTimeout(saveToastTimer);
      saveToastTimer = setTimeout(() => {
        el.saveStatus.classList.remove("is-saving");
        el.saveStatusText.textContent = "자동 저장됨";
      }, 900);
    } catch {
      el.saveStatusText.textContent = "저장 공간 부족";
    }
  }

  // 날짜 유틸리티 (로컬 시간 기준 파싱으로 타임존 오차 방지)
  function parseLocalDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
    const [year, month, day] = dateStr.split("-").map(Number);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      return null;
    }
    return d;
  }

  function addDays(dateObj, offset) {
    const next = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + offset);
    return next;
  }

  function toIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatTriggerDate(dateStr) {
    const d = parseLocalDate(dateStr);
    if (!d) return "";
    const weekday = WEEKDAYS_KO[d.getDay()];
    return `${dateStr} (${weekday})`;
  }

  function analyzeNextDay(endDateStr) {
    const endObj = parseLocalDate(endDateStr);
    if (!endObj) return null;
    const nextObj = addDays(endObj, 1);
    const nextIso = toIsoDate(nextObj);
    const dayOfWeek = nextObj.getDay();
    const holidayName = getHolidayName(nextIso);
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isWorkday = !isWeekend && !holidayName;
    const shortLabel = `${nextObj.getMonth() + 1}/${nextObj.getDate()}(${WEEKDAYS_KO[dayOfWeek]})`;
    return {
      nextIso,
      shortLabel,
      holidayName,
      isWeekend,
      isWorkday,
    };
  }

  function syncNextDayWorkdayFromEndDate() {
    const info = analyzeNextDay(state.endDate);
    if (!info) {
      state.nextDayWorkday = false;
      state.nextDayWorkdayManual = false;
      return;
    }
    state.nextDayWorkday = info.isWorkday;
    state.nextDayWorkdayManual = false;
  }

  function formatShortDate(dateObj) {
    const month = dateObj.getMonth() + 1;
    const day = dateObj.getDate();
    const weekday = WEEKDAYS_KO[dateObj.getDay()];
    return `${month}/${day} (${weekday})`;
  }

  function formatFullDate(dateObj) {
    const month = dateObj.getMonth() + 1;
    const day = dateObj.getDate();
    const weekday = WEEKDAYS_KO[dateObj.getDay()];
    return `${month}월 ${day}일 (${weekday})`;
  }

  function formatCurrency(amount) {
    return `${Math.round(amount).toLocaleString("ko-KR")}원`;
  }

  function getTotalDays() {
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    if (!start || !end) return 1;
    const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (diff < 1) return 1;
    return Math.min(diff, MAX_TRIP_DAYS);
  }

  function resolveDomesticAirportCode(rawValue) {
    const direct = extractAirportCode(rawValue);
    if (direct) return direct;
    const trimmed = (rawValue || "").trim().toLowerCase();
    if (!trimmed) return "";
    const found = WORLD_AIRPORTS.find(
      (a) => a.countryKo === "대한민국" && (a.nameKo.toLowerCase().includes(trimmed) || a.nameEn.toLowerCase().includes(trimmed))
    );
    return found ? found.code : "";
  }

  function clearAllUiHints() {
    showHint(el.dateErrorHint, "");
    showHint(el.flightSearchHint, "");
    showHint(el.domTransportSearchHint, "");
    showHint(el.aiRecommendError, "");
    showHint(el.domAiErrorHint, "");
    showHint(el.hotelErrorHint, "");
    showHint(el.hotelConfirmHint, "");
    showHint(el.aiItineraryError, "");
    showHint(el.visualErrorHint, "");
    showHint(el.flightConfirmHint, "");
    showHint(el.domConfirmHint, "");
    showHint(el.scheduleErrorHint, "");
    showHint(el.expenseErrorHint, "");
  }

  let isScheduleFormOpen = false;
  let activeExpenseCategoryFilter = "all";

  function resetTransientUiState() {
    isEditingFlight = false;
    isEditingDomTransport = false;
    isEditingHotel = false;
    isScheduleFormOpen = false;
    activeExpenseCategoryFilter = "all";
    hotelCollapsedByKey = {};
    lastAutoCity = "";
    uploadedScreenshots = [];
    domUploadedScreenshots = [];
    hotelUploadedScreenshots = [];
    renderScreenshotThumbs();
    renderDomScreenshotThumbs();
    renderHotelScreenshotThumbs();
    el.aiResultsWrap.hidden = true;
    el.aiRecommendList.innerHTML = "";
    el.domAiResultsWrap.hidden = true;
    el.domAiRecommendList.innerHTML = "";
    setAiResultsCollapsed(false);
    setDomAiResultsCollapsed(false);
    closeKoreanCalendar();
    clearAllUiHints();
  }

  function showHint(element, message) {
    if (!message) {
      element.textContent = "";
      element.hidden = true;
      return;
    }
    element.textContent = message;
    element.hidden = false;
  }

  // 렌더링: 여행 기본 정보
  function renderTripInfo() {
    el.tripTitle.value = state.title || "";
    el.startDate.value = state.startDate || "";
    el.endDate.value = state.endDate || "";
    el.startDate.defaultValue = "";
    el.endDate.defaultValue = "";

    if (state.startDate) {
      el.startDateText.textContent = formatTriggerDate(state.startDate);
      el.startDateTrigger.classList.remove("is-placeholder");
      el.startDateTrigger.classList.add("has-value");
      el.clearStartDateBtn.hidden = false;
    } else {
      el.startDateText.textContent = "출발일 선택";
      el.startDateTrigger.classList.add("is-placeholder");
      el.startDateTrigger.classList.remove("has-value");
      el.clearStartDateBtn.hidden = true;
    }

    if (state.endDate) {
      el.endDateText.textContent = formatTriggerDate(state.endDate);
      el.endDateTrigger.classList.remove("is-placeholder");
      el.endDateTrigger.classList.add("has-value");
      el.clearEndDateBtn.hidden = false;
    } else {
      el.endDateText.textContent = "도착일 선택";
      el.endDateTrigger.classList.add("is-placeholder");
      el.endDateTrigger.classList.remove("has-value");
      el.clearEndDateBtn.hidden = true;
    }

    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    const hasBothDates = Boolean(start && end);

    if (!hasBothDates) {
      el.tripDuration.textContent = "출발일과 도착일을 선택해 주세요";
      el.tripDuration.classList.add("is-empty");
    } else {
      const totalDays = getTotalDays();
      el.tripDuration.textContent = totalDays === 1 ? "당일치기" : `${totalDays - 1}박 ${totalDays}일`;
      el.tripDuration.classList.remove("is-empty");
    }

    const adults = Math.max(1, Math.min(8, Number(state.adults) || 1));
    el.adultsValue.textContent = `${adults}명`;
    el.adultsDecreaseBtn.disabled = adults <= 1;
    el.adultsIncreaseBtn.disabled = adults >= 8;

    // 다음 날 출근 토글 및 상태 배지
    el.nextDayWorkdayToggle.checked = Boolean(state.nextDayWorkday);
    const nextInfo = analyzeNextDay(state.endDate);
    el.workdayStatusBadge.classList.remove("is-workday", "is-holiday");

    if (!nextInfo) {
      if (state.nextDayWorkday) {
        el.workdayStatusBadge.textContent = "수동 설정 · 22시 이전 도착 우선";
        el.workdayStatusBadge.classList.add("is-workday");
      } else {
        el.workdayStatusBadge.textContent = "도착일을 선택하면 다음 날 출근 여부를 자동 판별합니다";
      }
    } else if (state.nextDayWorkdayManual) {
      if (state.nextDayWorkday) {
        el.workdayStatusBadge.textContent = `${nextInfo.shortLabel} 수동 ON · 22시 이전 도착 우선`;
        el.workdayStatusBadge.classList.add("is-workday");
      } else {
        el.workdayStatusBadge.textContent = `${nextInfo.shortLabel} 수동 OFF · 귀국 시간 제한 없음`;
        el.workdayStatusBadge.classList.add("is-holiday");
      }
    } else if (nextInfo.isWorkday) {
      el.workdayStatusBadge.textContent = `${nextInfo.shortLabel} 출근일 감지 · 22시 이전 도착 우선`;
      el.workdayStatusBadge.classList.add("is-workday");
    } else {
      const reason = nextInfo.holidayName || "주말";
      el.workdayStatusBadge.textContent = `${nextInfo.shortLabel} ${reason} 감지 · 귀국 시간 제한 없음`;
      el.workdayStatusBadge.classList.add("is-holiday");
    }

    document.title = state.title.trim() ? `${state.title.trim()} · 여행 플래너` : "여행 플래너";
  }

  // 렌더링: 일차별 탭
  function renderDayTabs() {
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);

    if (!start || !end) {
      el.dayTabs.innerHTML = "";
      el.dayTabs.hidden = true;
      return;
    }

    el.dayTabs.hidden = false;
    const totalDays = getTotalDays();
    if (state.activeDay > totalDays) {
      state.activeDay = totalDays;
    }

    el.dayTabs.innerHTML = "";

    for (let day = 1; day <= totalDays; day += 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day-tab" + (day === state.activeDay ? " is-active" : "");
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", day === state.activeDay ? "true" : "false");

      const labelSpan = document.createElement("span");
      labelSpan.className = "day-tab-label";
      labelSpan.textContent = `Day ${day}`;
      btn.appendChild(labelSpan);

      const dateSpan = document.createElement("span");
      dateSpan.className = "day-tab-date";
      dateSpan.textContent = formatShortDate(addDays(start, day - 1));
      btn.appendChild(dateSpan);

      btn.addEventListener("click", () => {
        if (state.activeDay === day) return;
        state.activeDay = day;
        saveState();
        renderDayTabs();
        renderSchedules();
      });

      el.dayTabs.appendChild(btn);
    }
  }

  function createPaymentBadgeEl(paymentType, cashPerPersonKRW = 0) {
    const safeType =
      paymentType === "cash_only" || paymentType === "cash_preferred" ? paymentType : "card_ok";
    const span = document.createElement("span");
    span.className = "payment-badge";
    if (safeType === "cash_only") {
      span.classList.add("is-cash-only");
      span.textContent = "💵 현금 필수 (Cash Only)";
    } else if (safeType === "cash_preferred") {
      span.classList.add("is-cash-preferred");
      span.textContent = "💴 현금 권장";
    } else {
      span.classList.add("is-card-ok");
      span.textContent = "💳 카드 가능";
    }
    if (safeType !== "card_ok" && Number(cashPerPersonKRW) > 0) {
      span.title = `1인당 예상 현금 약 ${Math.round(Number(cashPerPersonKRW)).toLocaleString("ko-KR")}원`;
    }
    return span;
  }

  // 렌더링: 선택된 일차의 일정 목록
  const SUB_REGION_PLACE_PATTERN =
    /오타루|조잔케이|비에이|후라노|노보리베쓰|노보리베츠|도야|아사히카와|하코다테|신치토세|치토세|기타히로시마|미나미구|마코마나이|모이와|샤코탄|요이치|미쓰이\s*아울렛|시로이\s*코이비토|교토|고베|나라|우지|아라시야마|유후인|벳푸|다자이후|구마모토|하코네|가마쿠라|에노시마|가와구치코|닛코|요코하마|디즈니|속초|양양|고성|삼척|동해|평창|주문진|경포|안목|서귀포|애월|성산|중문|우도|공항|터미널/;

  const SUB_REGION_CITY_TOKENS = [
    "오타루", "조잔케이", "비에이", "후라노", "노보리베쓰", "노보리베츠", "도야", "아사히카와", "하코다테",
    "신치토세", "치토세", "기타히로시마", "샤코탄", "요이치",
    "교토", "고베", "나라", "우지", "아라시야마", "유후인", "벳푸", "다자이후", "구마모토",
    "하코네", "가마쿠라", "에노시마", "가와구치코", "닛코", "요코하마",
    "속초", "양양", "고성", "삼척", "동해", "평창", "주문진", "서귀포", "애월", "성산", "중문", "우도",
  ];

  const KNOWN_OUTSIDE_LANDMARK_MAP = [
    { pattern: /타키나미|르타오|산카쿠|기타이치|오르골당|텐구야마|오타루\s*운하/i, city: "오타루" },
    { pattern: /청의\s*호수|흰수염\s*폭포|시키사이노오카|패치워크/i, city: "비에이" },
    { pattern: /팜\s*토미타|닝글\s*테라스/i, city: "후라노" },
    { pattern: /지옥계곡|오유누마|다테\s*시대촌/i, city: "노보리베쓰" },
    { pattern: /고료카쿠|하코다테산/i, city: "하코다테" },
    { pattern: /아사히야마\s*동물원/i, city: "아사히카와" },
  ];

  function calcHaversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function extractSubRegionToken(text) {
    const str = String(text || "").trim();
    if (!str) return "";
    for (const token of SUB_REGION_CITY_TOKENS) {
      if (str.includes(token)) return token === "신치토세" ? "치토세" : token;
    }
    for (const rule of KNOWN_OUTSIDE_LANDMARK_MAP) {
      if (rule.pattern.test(str)) return rule.city;
    }
    return "";
  }

  function buildMapSearchQuery(placeName, fallbackCity = "") {
    const cleanPlace = String(placeName || "").trim();
    const cleanCity = String(fallbackCity || "").trim();
    if (!cleanPlace) return cleanCity;
    if (!cleanCity || cleanPlace.includes(cleanCity)) return cleanPlace;
    if (SUB_REGION_PLACE_PATTERN.test(cleanPlace)) {
      return cleanPlace;
    }
    const knownSub = extractSubRegionToken(cleanPlace);
    if (knownSub && knownSub !== cleanCity) {
      return cleanPlace.includes(knownSub) ? cleanPlace : `${knownSub} ${cleanPlace}`;
    }
    return `${cleanCity} ${cleanPlace}`;
  }

  function resolveScheduleMapQuery(item, optionalDayItems = null) {
    const rawPlace = String(item?.mapPlace || item?.place || "").trim();
    const cleanPlace = rawPlace
      .replace(/\s*(?:체크인\s*및\s*휴식|숙소\s*복귀\s*및\s*휴식|복귀\s*및\s*휴식|체크아웃\s*및\s*짐\s*이동|체크인|체크아웃|복귀|출발)\s*$/g, "")
      .trim();
    const targetName = cleanPlace || rawPlace;
    const tripDestCity = (
      item?.city ||
      state.aiItinerary?.city ||
      getDefaultBaseCity() ||
      state.hotels?.city ||
      ""
    ).trim();

    // 0) 장소명이 이미 확정된 숙소명과 일치할 경우:
    //    그날의 당일치기/이동 목적지 도시명(예: '오타루')을 붙이지 않고 해당 숙소의 실제 숙박 거점 도시명 유지 또는 호텔명 그대로 검색
    const confirmedEntries = Object.entries(state.hotels?.confirmedByKey || {}).filter(
      ([, conf]) => conf && String(conf.name || "").trim()
    );
    if (confirmedEntries.length > 0 && targetName) {
      const normalizedTarget = targetName.toLowerCase();
      const preferredNightKey = item?.lodgingNightKey ? String(item.lodgingNightKey) : "";
      const matchedEntry =
        (preferredNightKey &&
          confirmedEntries.find(([k, c]) => {
            const cName = String(c.name || "").trim().toLowerCase();
            return k === preferredNightKey && (cName === normalizedTarget || normalizedTarget.includes(cName));
          })) ||
        confirmedEntries.find(([, c]) => {
          const cName = String(c.name || "").trim().toLowerCase();
          return (
            cName === normalizedTarget ||
            (cName.length >= 2 && normalizedTarget.includes(cName)) ||
            (normalizedTarget.length >= 2 && cName.includes(normalizedTarget))
          );
        });

      if (matchedEntry) {
        const [matchedNightKey] = matchedEntry;
        const rawBaseArea = String(getLocationForNightKey(matchedNightKey) || "").trim();
        let hotelBaseCity = "";
        if (tripDestCity && rawBaseArea.includes(tripDestCity)) {
          hotelBaseCity = tripDestCity;
        } else {
          const subTok = extractSubRegionToken(rawBaseArea);
          if (subTok) {
            hotelBaseCity = subTok;
          } else if (rawBaseArea) {
            hotelBaseCity = rawBaseArea.replace(/[·,/|()]+/g, " ").trim().split(/\s+/)[0] || "";
          }
        }
        if (!hotelBaseCity) hotelBaseCity = tripDestCity;

        if (!hotelBaseCity || targetName.includes(hotelBaseCity)) {
          return targetName;
        }
        // 이미 영문/한자/일어로 도시명이 포함된 호텔명(예: Sapporo, 札幌 등)이면 그대로 검색
        if (/sapporo|札幌|otaru|小樽|tokyo|東京|osaka|大阪|kyoto|京都|fukuoka|福岡/i.test(targetName)) {
          return targetName;
        }
        return `${hotelBaseCity} ${targetName}`;
      }
    }

    // 1) 아이템 자체 areaCity(백엔드 지정)가 여행 대표 도시와 다른 외곽·인근 도시인 경우
    const explicitAreaCity = String(item?.areaCity || "").trim();
    if (explicitAreaCity && explicitAreaCity !== tripDestCity) {
      return targetName.includes(explicitAreaCity)
        ? targetName
        : `${explicitAreaCity} ${targetName}`;
    }

    // 2) 장소명이나 메모에 외곽 도시·유명 시외 매장명(오타루·타키나미·르타오 등)이 포함된 경우
    const placeToken = extractSubRegionToken(targetName);
    if (placeToken && placeToken !== tripDestCity) {
      return targetName.includes(placeToken) ? targetName : `${placeToken} ${targetName}`;
    }
    if (SUB_REGION_PLACE_PATTERN.test(targetName)) {
      return targetName;
    }
    const memoToken = extractSubRegionToken(`${item?.memo || ""} ${item?.transitFromPrev || ""}`);
    if (memoToken && memoToken !== tripDestCity) {
      return targetName.includes(memoToken) ? targetName : `${memoToken} ${targetName}`;
    }

    // 3) 같은 Day의 다른 일정 또는 위도·경도 거리로 외곽 도시 체류 여부 판별 (> 18km 떨어져 있으면 대표 도시 접두 금지)
    const dayItems = Array.isArray(optionalDayItems)
      ? optionalDayItems
      : Object.values(state.schedulesByDay || {}).find(
          (arr) => Array.isArray(arr) && arr.some((x) => x === item || (item?.id && x?.id === item.id))
        ) || [];

    const itemLat = Number(item?.lat);
    const itemLng = Number(item?.lng);
    const hasCoords = Number.isFinite(itemLat) && Number.isFinite(itemLng) && itemLat !== 0 && itemLng !== 0;

    if (hasCoords) {
      // 같은 날 주변(10km 이내) 항목 중 명확한 외곽 도시명이 있으면 우선 사용
      const nearbySub = dayItems.find((other) => {
        if (!other || other === item) return false;
        const oLat = Number(other.lat);
        const oLng = Number(other.lng);
        if (!Number.isFinite(oLat) || !Number.isFinite(oLng) || oLat === 0 || oLng === 0) return false;
        const tok = extractSubRegionToken(`${other.areaCity || ""} ${other.place || ""}`);
        return Boolean(tok && tok !== tripDestCity && calcHaversineKm(itemLat, itemLng, oLat, oLng) <= 10);
      });
      if (nearbySub) {
        const subTok = extractSubRegionToken(`${nearbySub.areaCity || ""} ${nearbySub.place || ""}`);
        if (subTok && subTok !== tripDestCity) {
          return targetName.includes(subTok) ? targetName : `${subTok} ${targetName}`;
        }
      }

      // Day 1 대표 도시 중심점(또는 날씨 좌표)에서 18km 이상 떨어져 있으면 대표 도시명(예: '삿포로 ')을 붙이지 않음
      const weatherLat = Number(state.weather?.coords?.lat);
      const weatherLng = Number(state.weather?.coords?.lng);
      const day1Items = Array.isArray(state.schedulesByDay?.["1"]) ? state.schedulesByDay["1"] : [];
      const day1Anchor = day1Items.find((d) => {
        const lat = Number(d?.lat);
        const lng = Number(d?.lng);
        const tok = extractSubRegionToken(`${d?.areaCity || ""} ${d?.place || ""}`);
        return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 && (!tok || tok === tripDestCity);
      });
      const anchorLat = Number.isFinite(weatherLat) && weatherLat !== 0 ? weatherLat : Number(day1Anchor?.lat);
      const anchorLng = Number.isFinite(weatherLng) && weatherLng !== 0 ? weatherLng : Number(day1Anchor?.lng);
      if (
        Number.isFinite(anchorLat) &&
        Number.isFinite(anchorLng) &&
        anchorLat !== 0 &&
        anchorLng !== 0 &&
        calcHaversineKm(itemLat, itemLng, anchorLat, anchorLng) > 18
      ) {
        return targetName;
      }
    }

    return buildMapSearchQuery(targetName, tripDestCity);
  }

  function formatUsedModelLabel(dataOrStr) {
    if (!dataOrStr) return "";
    if (typeof dataOrStr === "string") return dataOrStr.trim();
    const direct = String(dataOrStr.usedModel || "").trim();
    if (direct) return direct;
    const model = String(dataOrStr.modelUsed || "").trim();
    if (!model) return "";
    const level = String(dataOrStr.thinkingLevel || "").trim().toLowerCase();
    if (level && level !== "none" && level !== "default") {
      return `${model} (${level})`;
    }
    return model;
  }

  function renderSchedules() {
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);

    if (!start || !end) {
      el.activeDaySubtitle.textContent = "출발일과 도착일을 선택해 주세요";
      el.activeDayWeatherBadge.hidden = true;
      if (el.itineraryUsedModelBadge) el.itineraryUsedModelBadge.hidden = true;
      el.openRainyPlanBBtn.hidden = true;
      if (el.reverifyLodgingRouteBtn) el.reverifyLodgingRouteBtn.hidden = true;
      el.dayScheduleCount.hidden = true;
      el.toggleScheduleFormBtn.hidden = true;
      el.scheduleForm.hidden = true;
      el.scheduleList.innerHTML = "";

      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "출발일과 도착일을 선택해 주세요.";
      el.scheduleList.appendChild(empty);
      return;
    }

    el.dayScheduleCount.hidden = false;
    el.toggleScheduleFormBtn.hidden = false;
    el.toggleScheduleFormBtn.setAttribute("aria-expanded", isScheduleFormOpen ? "true" : "false");
    el.toggleScheduleFormBtn.textContent = isScheduleFormOpen ? "입력 폼 닫기 ▲" : "+ 수동 일정 직접 추가";
    el.scheduleForm.hidden = !isScheduleFormOpen;

    const dayKey = String(state.activeDay);
    const targetDate = addDays(start, state.activeDay - 1);
    const targetIso = toIsoDate(targetDate);
    el.activeDaySubtitle.textContent = `Day ${state.activeDay} · ${formatFullDate(targetDate)}`;

    // 일차별 날씨 배지 및 우천 플랜 B 버튼 상태 반영
    const dayWeather = Array.isArray(state.weather?.daily)
      ? state.weather.daily.find((d) => d.date === targetIso || Number(d.day) === Number(state.activeDay))
      : null;

    if (dayWeather) {
      el.activeDayWeatherBadge.textContent = `${dayWeather.icon} ${dayWeather.tempMin}°C / ${dayWeather.tempMax}°C · 강수 ${dayWeather.precipProb}%`;
      el.activeDayWeatherBadge.classList.toggle("is-rain", Boolean(dayWeather.isRainOrSnow));
      el.activeDayWeatherBadge.hidden = false;
    } else {
      el.activeDayWeatherBadge.hidden = true;
    }

    const items = Array.isArray(state.schedulesByDay[dayKey]) ? [...state.schedulesByDay[dayKey]] : [];
    items.sort((a, b) => {
      if (a.time && b.time) return a.time.localeCompare(b.time);
      if (a.time && !b.time) return -1;
      if (!a.time && b.time) return 1;
      return 0;
    });

    el.dayScheduleCount.textContent = `${items.length}개 일정`;
    el.scheduleList.innerHTML = "";

    const hasConfirmedHotel = Boolean(
      state.hotels?.confirmedByKey?.all?.name ||
        Object.values(state.hotels?.confirmedByKey || {}).some((h) => h && h.name)
    );
    const hasAnySchedule = Object.values(state.schedulesByDay || {}).some(
      (arr) => Array.isArray(arr) && arr.length > 0
    );
    if (el.reverifyLodgingRouteBtn) {
      el.reverifyLodgingRouteBtn.hidden = !(hasConfirmedHotel && hasAnySchedule);
    }
    if (el.itineraryUsedModelBadge) {
      const modelLabel = hasAnySchedule ? formatUsedModelLabel(state.aiItinerary?.usedModel) : "";
      if (modelLabel) {
        el.itineraryUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
        el.itineraryUsedModelBadge.hidden = false;
      } else {
        el.itineraryUsedModelBadge.textContent = "";
        el.itineraryUsedModelBadge.hidden = true;
      }
    }

    if (items.length === 0) {
      el.openRainyPlanBBtn.hidden = true;
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "아직 등록된 일정이 없습니다. 위에서 첫 일정을 추가해 보세요.";
      el.scheduleList.appendChild(empty);
      return;
    }

    el.openRainyPlanBBtn.hidden = false;
    const isWetDay = Boolean(dayWeather && dayWeather.isRainOrSnow);
    el.openRainyPlanBBtn.classList.toggle("is-recommended", isWetDay);
    el.openRainyPlanBBtn.textContent = isWetDay ? "☔ 비 예보 · 실내 플랜 B 확인" : "☔ 우천 플랜 B 제안";

    items.forEach((item, idx) => {
      if (idx > 0 && item.transitFromPrev && String(item.transitFromPrev).trim()) {
        const transitLi = document.createElement("li");
        transitLi.className = "schedule-transit-connector";
        transitLi.setAttribute("aria-label", `이동 정보: ${item.transitFromPrev}`);

        const lineL = document.createElement("span");
        lineL.className = "schedule-transit-line";
        const pill = document.createElement("span");
        pill.className = "schedule-transit-pill";
        pill.textContent = String(item.transitFromPrev).trim();
        const lineR = document.createElement("span");
        lineR.className = "schedule-transit-line";

        transitLi.append(lineL, pill, lineR);
        el.scheduleList.appendChild(transitLi);
      }

      const li = document.createElement("li");
      li.className = "schedule-item";

      const mainDiv = document.createElement("div");
      mainDiv.className = "schedule-main";

      const timeBadge = document.createElement("span");
      timeBadge.className = "schedule-time-badge" + (item.time ? "" : " is-empty");
      timeBadge.textContent = item.time || "시간 미정";

      const contentDiv = document.createElement("div");
      contentDiv.className = "schedule-content";

      const placeRow = document.createElement("div");
      placeRow.className = "schedule-place-row";

      const placeP = document.createElement("p");
      placeP.className = "schedule-place";
      placeP.textContent = item.place;
      placeRow.appendChild(placeP);

      if (item.paymentType || Number(item.estimatedCashPerPersonKRW) > 0) {
        placeRow.appendChild(
          createPaymentBadgeEl(item.paymentType || "card_ok", item.estimatedCashPerPersonKRW || 0)
        );
      }

      const admCost = Number(item.estimatedAdmissionPerPersonKRW) || 0;
      const admNote = String(item.admissionNote || "").trim();
      const hasRestaurantOpts = Array.isArray(item.restaurantOptions) && item.restaurantOptions.length > 0;
      if (admCost > 0) {
        const admBadge = document.createElement("span");
        admBadge.className = "admission-badge";
        admBadge.textContent = `🎟️ 입장료 1인 약 ${Math.round(admCost).toLocaleString("ko-KR")}원`;
        if (admNote) admBadge.title = admNote;
        placeRow.appendChild(admBadge);
      } else if (!hasRestaurantOpts && admNote.includes("무료")) {
        const freeBadge = document.createElement("span");
        freeBadge.className = "admission-badge is-free";
        freeBadge.textContent = "🆓 무료 입장";
        freeBadge.title = admNote;
        placeRow.appendChild(freeBadge);
      }

      contentDiv.appendChild(placeRow);

      if (item.memo && item.memo.trim()) {
        const memoP = document.createElement("p");
        memoP.className = "schedule-memo";
        memoP.textContent = item.memo;
        contentDiv.appendChild(memoP);
      }

      const mapQuery = encodeURIComponent(resolveScheduleMapQuery(item));

      const metaRow = document.createElement("div");
      metaRow.className = "schedule-meta-row";

      if (item.hoursInfo && item.hoursInfo.trim()) {
        const hoursSpan = document.createElement("span");
        hoursSpan.className = "schedule-hours-info";
        hoursSpan.textContent = `🕒 ${item.hoursInfo.trim()}`;
        metaRow.appendChild(hoursSpan);
      }

      if (item.visitStatus) {
        const inlineStatus = document.createElement("span");
        inlineStatus.className = "schedule-status-inline";
        if (item.visitStatus === "방문 가능") {
          inlineStatus.textContent = "· 영업 검증됨";
        } else {
          inlineStatus.classList.add("is-alert");
          inlineStatus.textContent = `· ${item.visitStatus}`;
        }
        metaRow.appendChild(inlineStatus);
      }

      if (currentMode === "domestic") {
        const naverLink = document.createElement("a");
        naverLink.className = "schedule-map-link is-naver";
        naverLink.href = `https://map.naver.com/p/search/${mapQuery}`;
        naverLink.target = "_blank";
        naverLink.rel = "noopener noreferrer";
        naverLink.textContent = "네이버 지도 ↗";
        metaRow.appendChild(naverLink);

        const kakaoLink = document.createElement("a");
        kakaoLink.className = "schedule-map-link is-kakao";
        kakaoLink.href = `https://map.kakao.com/link/search/${mapQuery}`;
        kakaoLink.target = "_blank";
        kakaoLink.rel = "noopener noreferrer";
        kakaoLink.textContent = "카카오맵 ↗";
        metaRow.appendChild(kakaoLink);
      } else {
        const mapLink = document.createElement("a");
        mapLink.className = "schedule-map-link";
        mapLink.href = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
        mapLink.target = "_blank";
        mapLink.rel = "noopener noreferrer";
        mapLink.textContent = "구글 지도 확인 ↗";
        metaRow.appendChild(mapLink);
      }

      contentDiv.appendChild(metaRow);

      // 점심·저녁 식사 1~3순위 맛집 추천 영역
      if (Array.isArray(item.restaurantOptions) && item.restaurantOptions.length > 0) {
        const restBox = document.createElement("div");
        restBox.className = "restaurant-options-box";

        const restHeader = document.createElement("div");
        restHeader.className = "restaurant-options-header";
        restHeader.textContent = "🍽️ 웨이팅·영업 검증 맛집 추천 (1~3순위)";
        restBox.appendChild(restHeader);

        const restList = document.createElement("ul");
        restList.className = "restaurant-options-list";

        item.restaurantOptions.forEach((opt) => {
          const isSelected = item.selectedRestaurantRank
            ? Number(item.selectedRestaurantRank) === Number(opt.rank)
            : opt.name === item.place;

          const optLi = document.createElement("li");
          optLi.className = "restaurant-option-item" + (isSelected ? " is-selected" : "");

          const optTop = document.createElement("div");
          optTop.className = "restaurant-option-top";

          const optLeft = document.createElement("div");
          optLeft.className = "restaurant-option-left";

          const rankBadge = document.createElement("span");
          rankBadge.className = "restaurant-rank-badge" + (opt.rank === 1 ? " is-rank-1" : "");
          rankBadge.textContent = `${opt.rank}순위`;

          const nameSpan = document.createElement("strong");
          nameSpan.className = "restaurant-option-name";
          nameSpan.textContent = opt.name;

          optLeft.append(rankBadge, nameSpan);

          if (opt.ratingLabel) {
            const ratingBadge = document.createElement("span");
            ratingBadge.className = "restaurant-rating-badge";
            ratingBadge.textContent = opt.ratingLabel;
            optLeft.appendChild(ratingBadge);
          }

          const estCost = Number(opt.estimatedCostPerPersonKRW);
          const costBadgeText =
            (opt.priceNote && String(opt.priceNote).trim()) ||
            (Number.isFinite(estCost) && estCost > 0 ? `예상 1인 약 ${Math.round(estCost).toLocaleString("ko-KR")}원` : "");
          if (costBadgeText) {
            const priceBadge = document.createElement("span");
            priceBadge.className = "restaurant-price-badge";
            priceBadge.textContent = costBadgeText;
            optLeft.appendChild(priceBadge);
          }

          if (opt.paymentType) {
            optLeft.appendChild(
              createPaymentBadgeEl(opt.paymentType, opt.estimatedCashPerPersonKRW || estCost || 0)
            );
          }

          optTop.appendChild(optLeft);

          if (isSelected) {
            const selPill = document.createElement("span");
            selPill.className = "restaurant-selected-pill";
            selPill.textContent = "선택됨 ✓";
            optTop.appendChild(selPill);
          } else {
            const switchBtn = document.createElement("button");
            switchBtn.type = "button";
            switchBtn.className = "action-chip";
            switchBtn.textContent = "이 식당으로 변경";
            switchBtn.addEventListener("click", () => {
              const dayArr = state.schedulesByDay[dayKey];
              if (!Array.isArray(dayArr)) return;
              const itemIdx = dayArr.findIndex((s) => s.id === item.id);
              if (itemIdx < 0) return;
              const targetItem = dayArr[itemIdx];
              targetItem.place = opt.name;
              if (opt.signatureMenu) targetItem.memo = opt.signatureMenu;
              if (opt.verifiedHours) targetItem.hoursInfo = opt.verifiedHours;
              if (opt.paymentType) targetItem.paymentType = opt.paymentType;
              if (opt.paymentType === "card_ok") {
                targetItem.estimatedCashPerPersonKRW = 0;
              } else {
                targetItem.estimatedCashPerPersonKRW =
                  Number(opt.estimatedCashPerPersonKRW) > 0
                    ? Math.round(Number(opt.estimatedCashPerPersonKRW))
                    : Math.round(Number(opt.estimatedCostPerPersonKRW) || 0);
              }
              if (opt.lat && opt.lng) {
                targetItem.lat = opt.lat;
                targetItem.lng = opt.lng;
              } else {
                targetItem.lat = null;
                targetItem.lng = null;
              }
              targetItem.selectedRestaurantRank = opt.rank;
              upsertMealExpenseForScheduleItem(dayKey, itemIdx, targetItem);
              saveState();
              renderSchedules();
              renderExpenses();
            });
            optTop.appendChild(switchBtn);
          }

          optLi.appendChild(optTop);

          if (opt.signatureMenu) {
            const menuP = document.createElement("p");
            menuP.className = "restaurant-option-menu";
            menuP.textContent = opt.signatureMenu;
            optLi.appendChild(menuP);
          }

          const optMeta = document.createElement("div");
          optMeta.className = "restaurant-option-meta";

          if (opt.verifiedHours) {
            const hSpan = document.createElement("span");
            hSpan.textContent = `🕒 ${opt.verifiedHours}`;
            optMeta.appendChild(hSpan);
          }

          if (opt.waitingInfo) {
            const wSpan = document.createElement("span");
            wSpan.className = "restaurant-waiting-tag";
            wSpan.textContent = `⏳ ${opt.waitingInfo}`;
            optMeta.appendChild(wSpan);
          }

          const optMapQuery = encodeURIComponent(
            resolveScheduleMapQuery({ ...item, place: opt.name, mapPlace: "" })
          );
          if (currentMode === "domestic") {
            const nLink = document.createElement("a");
            nLink.className = "schedule-map-link is-naver";
            nLink.href = `https://map.naver.com/p/search/${optMapQuery}`;
            nLink.target = "_blank";
            nLink.rel = "noopener noreferrer";
            nLink.textContent = "네이버 지도 ↗";
            optMeta.appendChild(nLink);

            const kLink = document.createElement("a");
            kLink.className = "schedule-map-link is-kakao";
            kLink.href = `https://map.kakao.com/link/search/${optMapQuery}`;
            kLink.target = "_blank";
            kLink.rel = "noopener noreferrer";
            kLink.textContent = "카카오맵 ↗";
            optMeta.appendChild(kLink);
          } else {
            const gLink = document.createElement("a");
            gLink.className = "schedule-map-link";
            gLink.href = `https://www.google.com/maps/search/?api=1&query=${optMapQuery}`;
            gLink.target = "_blank";
            gLink.rel = "noopener noreferrer";
            gLink.textContent = "구글 지도 ↗";
            optMeta.appendChild(gLink);
          }

          optLi.appendChild(optMeta);
          restList.appendChild(optLi);
        });

        restBox.appendChild(restList);
        contentDiv.appendChild(restBox);
      }

      mainDiv.appendChild(timeBadge);
      mainDiv.appendChild(contentDiv);

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "schedule-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "action-chip";
      editBtn.textContent = "수정";
      editBtn.addEventListener("click", () => openEditModal(dayKey, item.id));

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "action-chip is-danger";
      deleteBtn.textContent = "삭제";
      deleteBtn.addEventListener("click", () => deleteSchedule(dayKey, item.id));

      actionsDiv.appendChild(editBtn);
      actionsDiv.appendChild(deleteBtn);

      li.appendChild(mainDiv);
      li.appendChild(actionsDiv);
      el.scheduleList.appendChild(li);
    });
  }

  const CHECKLIST_SYNONYM_GROUPS = [
    { key: "boots", patterns: ["부츠", "방한화", "신발", "운동화", "워커", "아이젠"] },
    { key: "battery", patterns: ["보조배터리", "보조 배터리", "파워뱅크"] },
    { key: "adapter", patterns: ["어댑터", "돼지코", "변압기", "멀티어댑터"] },
    { key: "medicine", patterns: ["상비약", "감기약", "멀미약", "소화제", "진통제"] },
    { key: "license", patterns: ["운전면허", "면허증"] },
    { key: "passport", patterns: ["여권"] },
    { key: "umbrella", patterns: ["우산", "우비"] },
    { key: "gloves_scarf", patterns: ["장갑", "목도리", "머플러"] },
    { key: "outerwear", patterns: ["패딩", "방풍", "경량패딩", "롱패딩", "겉옷", "바람막이"] },
  ];

  function getChecklistSynonymKeys(text) {
    const compact = String(text || "").toLowerCase().replace(/\s+/g, "");
    const rawLower = String(text || "").toLowerCase();
    const matched = [];
    CHECKLIST_SYNONYM_GROUPS.forEach((group) => {
      if (group.patterns.some((p) => rawLower.includes(p) || compact.includes(p.replace(/\s+/g, "")))) {
        matched.push(group.key);
      }
    });
    return matched;
  }

  function findSimilarChecklistItem(text, list = state.checklist) {
    const clean = String(text || "").trim();
    if (!clean) return null;
    const cleanNorm = clean.toLowerCase().replace(/\s+/g, "");
    const newKeys = getChecklistSynonymKeys(clean);

    for (const existing of list) {
      const exText = String(existing.text || "").trim();
      const exNorm = exText.toLowerCase().replace(/\s+/g, "");
      if (!exNorm) continue;
      if (exNorm === cleanNorm) return existing;
      if (exNorm.length >= 2 && cleanNorm.length >= 2 && (exNorm.includes(cleanNorm) || cleanNorm.includes(exNorm))) {
        return existing;
      }
    }

    if (newKeys.length > 0) {
      const coveredKeys = new Set();
      let lastMatchedItem = null;
      list.forEach((existing) => {
        const exKeys = getChecklistSynonymKeys(existing.text);
        exKeys.forEach((k) => {
          if (newKeys.includes(k)) {
            coveredKeys.add(k);
            lastMatchedItem = existing;
          }
        });
      });
      if (newKeys.every((k) => coveredKeys.has(k))) {
        return lastMatchedItem;
      }
    }

    return null;
  }

  function addChecklistItem(text, { allowAlert = false } = {}) {
    const clean = String(text || "").trim();
    if (!clean) return { added: false, duplicateOf: null };
    const duplicate = findSimilarChecklistItem(clean, state.checklist);
    if (duplicate) {
      if (allowAlert) {
        showToast(`이미 유사한 준비물('${duplicate.text}')이 등록되어 있습니다.`);
      }
      return { added: false, duplicateOf: duplicate };
    }
    state.checklist.push({
      id: generateId(),
      text: clean,
      done: false,
    });
    return { added: true, duplicateOf: null };
  }

  function dedupeChecklistItems() {
    const kept = [];
    let removedCount = 0;
    state.checklist.forEach((item) => {
      const clean = String(item.text || "").trim();
      if (!clean) {
        removedCount += 1;
        return;
      }
      const dup = findSimilarChecklistItem(clean, kept);
      if (dup) {
        if (item.done) dup.done = true;
        removedCount += 1;
      } else {
        kept.push({ ...item, text: clean });
      }
    });
    if (removedCount > 0) {
      state.checklist = kept;
      saveState();
      renderChecklist();
      showToast(`유사·중복 준비물 ${removedCount}개를 정리했습니다!`);
    } else {
      showToast("중복된 준비물이 없습니다.");
    }
  }

  // 렌더링: 준비물 체크리스트
  function renderChecklist() {
    const total = state.checklist.length;
    const doneCount = state.checklist.filter((item) => item.done).length;
    const percent = total === 0 ? 0 : Math.round((doneCount / total) * 100);

    el.checklistProgressText.textContent = `${doneCount} / ${total} 완료`;
    el.checklistProgressBar.style.width = `${percent}%`;
    updateSectionCollapseUI("checklist");
    el.checklistItems.innerHTML = "";

    if (total === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "챙겨야 할 준비물을 추가해 보세요.";
      el.checklistItems.appendChild(empty);
      return;
    }

    state.checklist.forEach((item) => {
      const li = document.createElement("li");
      li.className = "checklist-item" + (item.done ? " is-done" : "");

      const label = document.createElement("label");
      label.className = "checklist-label";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "checklist-checkbox";
      checkbox.checked = Boolean(item.done);
      checkbox.addEventListener("change", () => toggleChecklistItem(item.id));

      const textSpan = document.createElement("span");
      textSpan.className = "checklist-text";
      textSpan.textContent = item.text;

      label.appendChild(checkbox);
      label.appendChild(textSpan);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "icon-btn";
      removeBtn.setAttribute("aria-label", `${item.text} 삭제`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => deleteChecklistItem(item.id));

      li.appendChild(label);
      li.appendChild(removeBtn);
      el.checklistItems.appendChild(li);
    });
  }

  function inferExpenseCategory(item) {
    if (item && typeof item.category === "string" && item.category.trim()) {
      return item.category.trim();
    }
    const src = String(item?.source || "");
    const title = String(item?.title || "");
    if (src === "flight" || src === "domestic_transport" || /항공권|교통|렌터카|기차|KTX|SRT|버스/.test(title)) {
      return "교통·항공";
    }
    if (src.startsWith("hotel_") || /숙박|호텔|료칸|펜션/.test(title)) {
      return "숙박";
    }
    if (src.startsWith("meal_") || /식비|식사|점심|저녁|맛집/.test(title)) {
      return "식비";
    }
    if (src.startsWith("admission_") || /입장료|관람료/.test(title)) {
      return "관광·입장료";
    }
    return "기타";
  }

  function getExpenseCategoryBadgeClass(cat) {
    if (cat === "식비") return "is-meal";
    if (cat === "관광·입장료") return "is-admission";
    if (cat === "교통·항공") return "is-transport";
    if (cat === "숙박") return "is-hotel";
    return "";
  }

  function getMealSlotLabel(timeStr) {
    const m = String(timeStr || "").match(/^(\d{1,2})/);
    if (!m) return "식사";
    const hh = Number(m[1]);
    if (Number.isNaN(hh)) return "식사";
    if (hh < 11) return "아침";
    if (hh < 15) return "점심";
    return "저녁";
  }

  function getSelectedRestaurantOption(item) {
    if (!item || !Array.isArray(item.restaurantOptions) || item.restaurantOptions.length === 0) {
      return null;
    }
    if (item.selectedRestaurantRank) {
      const byRank = item.restaurantOptions.find((opt) => Number(opt.rank) === Number(item.selectedRestaurantRank));
      if (byRank) return byRank;
    }
    const byName = item.restaurantOptions.find((opt) => opt.name === item.place);
    return byName || item.restaurantOptions[0];
  }

  function upsertMealExpenseForScheduleItem(dayKey, itemIndex, item, adults = getCurrentAdults()) {
    const selectedOpt = getSelectedRestaurantOption(item);
    if (!selectedOpt) return false;

    const isLodgingIncluded = /숙박\s*플랜\s*포함|조식\s*포함|석식\s*포함/i.test(
      `${item.place || ""} ${item.memo || ""} ${selectedOpt.priceNote || ""}`
    );
    const perPerson = Number(selectedOpt.estimatedCostPerPersonKRW);
    if (isLodgingIncluded || !Number.isFinite(perPerson) || perPerson <= 0) {
      removeMealExpenseForScheduleItem(dayKey, item, itemIndex);
      if (item && item.mealExpenseSource) {
        delete item.mealExpenseSource;
      }
      return false;
    }

    const cleanPerPerson = Math.round(perPerson);
    const sourceKey = item.mealExpenseSource || `meal_${dayKey}_${itemIndex}`;
    item.mealExpenseSource = sourceKey;

    const mealLabel = getMealSlotLabel(item.time);
    const restName = String(selectedOpt.name || item.place || "추천 식당").trim();
    const title = `[Day ${dayKey} ${mealLabel}] ${restName} (예상)`;
    const totalAmount = Math.round(cleanPerPerson * Math.max(1, Math.min(8, Number(adults) || 1)));

    const existing = state.expenses.find((exp) => exp.source === sourceKey);
    if (existing) {
      existing.category = "식비";
      existing.title = title;
      existing.amount = totalAmount;
      existing.perPersonMealCost = cleanPerPerson;
    } else {
      state.expenses.push({
        id: generateId(),
        category: "식비",
        title,
        amount: totalAmount,
        source: sourceKey,
        perPersonMealCost: cleanPerPerson,
      });
    }
    return true;
  }

  function syncAllMealExpensesFromItinerary({ replaceExistingMealExpenses = false } = {}) {
    if (replaceExistingMealExpenses) {
      state.expenses = state.expenses.filter((exp) => !(typeof exp.source === "string" && exp.source.startsWith("meal_")));
    }

    const adults = getCurrentAdults();
    const sortedDays = Object.keys(state.schedulesByDay || {}).sort((a, b) => Number(a) - Number(b));
    let syncedCount = 0;

    sortedDays.forEach((dayKey) => {
      const list = state.schedulesByDay[dayKey];
      if (!Array.isArray(list)) return;
      list.forEach((item, idx) => {
        if (upsertMealExpenseForScheduleItem(dayKey, idx, item, adults)) {
          syncedCount += 1;
        }
      });
    });

    return syncedCount;
  }

  function recalculateMealExpensesForAdults(adults) {
    const safeAdults = Math.max(1, Math.min(8, Number(adults) || 1));
    state.expenses.forEach((exp) => {
      if (typeof exp.source === "string" && exp.source.startsWith("meal_")) {
        const unitCost = Number(exp.perPersonMealCost);
        if (Number.isFinite(unitCost) && unitCost > 0) {
          exp.amount = Math.round(unitCost * safeAdults);
        }
      }
    });
  }

  function removeMealExpenseForScheduleItem(dayKey, item, itemIndex) {
    const fallbackSource = itemIndex >= 0 ? `meal_${dayKey}_${itemIndex}` : "";
    const targetSource = (item && item.mealExpenseSource) || fallbackSource;
    if (!targetSource) return;
    state.expenses = state.expenses.filter((exp) => exp.source !== targetSource);
  }

  function removeAdmissionExpenseForScheduleItem(dayKey, item, itemIndex) {
    const fallbackSource = itemIndex >= 0 ? `admission_${dayKey}_${itemIndex}` : "";
    const targetSource = (item && item.admissionExpenseSource) || fallbackSource;
    if (!targetSource) return;
    state.expenses = state.expenses.filter((exp) => exp.source !== targetSource);
  }

  function upsertAdmissionExpenseForScheduleItem(dayKey, itemIndex, item, adults = getCurrentAdults()) {
    const perPerson = Number(item?.estimatedAdmissionPerPersonKRW);
    if (!Number.isFinite(perPerson) || perPerson <= 0) {
      removeAdmissionExpenseForScheduleItem(dayKey, item, itemIndex);
      if (item && item.admissionExpenseSource) {
        delete item.admissionExpenseSource;
      }
      return false;
    }

    const cleanPerPerson = Math.round(perPerson);
    const sourceKey = item.admissionExpenseSource || `admission_${dayKey}_${itemIndex}`;
    item.admissionExpenseSource = sourceKey;

    const rawFacility = String(item.admissionFacilityName || item.place || "관광지").trim();
    const feeSuffix = /입장료|이용료|관람료$/.test(rawFacility) ? rawFacility : `${rawFacility} 입장료`;
    const title = `[Day ${dayKey}] ${feeSuffix} (예상)`;
    const totalAmount = Math.round(cleanPerPerson * Math.max(1, Math.min(8, Number(adults) || 1)));
    const paymentMethod =
      item.paymentType === "cash_only" || item.paymentType === "cash_preferred" ? "cash" : "card";

    const existing = state.expenses.find((exp) => exp.source === sourceKey);
    if (existing) {
      existing.category = "관광·입장료";
      existing.name = title;
      existing.title = title;
      existing.amount = totalAmount;
      existing.amountKRW = totalAmount;
      existing.currency = "KRW";
      existing.originalCurrency = "KRW";
      existing.originalAmount = totalAmount;
      existing.paymentMethod = paymentMethod;
      existing.perPersonAdmissionCost = cleanPerPerson;
    } else {
      state.expenses.push({
        id: generateId(),
        category: "관광·입장료",
        name: title,
        title,
        amount: totalAmount,
        amountKRW: totalAmount,
        currency: "KRW",
        originalCurrency: "KRW",
        originalAmount: totalAmount,
        paymentMethod,
        source: sourceKey,
        perPersonAdmissionCost: cleanPerPerson,
      });
    }
    return true;
  }

  function syncAllAdmissionExpensesFromItinerary({ replaceExistingAdmissionExpenses = false } = {}) {
    if (replaceExistingAdmissionExpenses) {
      state.expenses = state.expenses.filter(
        (exp) => !(typeof exp.source === "string" && exp.source.startsWith("admission_"))
      );
    }

    const adults = getCurrentAdults();
    const sortedDays = Object.keys(state.schedulesByDay || {}).sort((a, b) => Number(a) - Number(b));
    let syncedCount = 0;

    sortedDays.forEach((dayKey) => {
      const list = state.schedulesByDay[dayKey];
      if (!Array.isArray(list)) return;
      list.forEach((item, idx) => {
        if (upsertAdmissionExpenseForScheduleItem(dayKey, idx, item, adults)) {
          syncedCount += 1;
        }
      });
    });

    return syncedCount;
  }

  function recalculateAdmissionExpensesForAdults(adults) {
    const safeAdults = Math.max(1, Math.min(8, Number(adults) || 1));
    state.expenses.forEach((exp) => {
      if (typeof exp.source === "string" && exp.source.startsWith("admission_")) {
        const unitCost = Number(exp.perPersonAdmissionCost);
        if (Number.isFinite(unitCost) && unitCost > 0) {
          const nextAmount = Math.round(unitCost * safeAdults);
          exp.amount = nextAmount;
          exp.amountKRW = nextAmount;
          exp.originalAmount = nextAmount;
        }
      }
    });
  }

  const CURRENCY_UNITS = {
    KRW: 1,
    JPY: 100,
    USD: 1,
    EUR: 1,
    TWD: 1,
    VND: 100,
    THB: 1,
  };

  const CURRENCY_SYMBOLS = {
    KRW: "",
    JPY: "¥",
    USD: "$",
    EUR: "€",
    TWD: "NT$",
    VND: "₫",
    THB: "฿",
  };

  function getExchangeRates() {
    return { ...DEFAULT_EXCHANGE_RATES, ...(state.exchangeRates || {}) };
  }

  function convertCurrencyToKRW(amount, currency = "KRW", rates = getExchangeRates()) {
    const val = Number(amount);
    if (!Number.isFinite(val) || val < 0) return 0;
    if (!currency || currency === "KRW") return Math.round(val);
    const unit = CURRENCY_UNITS[currency] || 1;
    const rate = Number(rates[currency]) || DEFAULT_EXCHANGE_RATES[currency] || 1;
    return Math.round((val / unit) * rate);
  }

  function convertKRWToCurrency(krw, currency = "JPY", rates = getExchangeRates()) {
    const val = Number(krw);
    if (!Number.isFinite(val) || val <= 0) return 0;
    if (!currency || currency === "KRW") return Math.round(val);
    const unit = CURRENCY_UNITS[currency] || 1;
    const rate = Number(rates[currency]) || DEFAULT_EXCHANGE_RATES[currency] || 1;
    if (rate <= 0) return 0;
    return (val / rate) * unit;
  }

  function formatForeignBadgeAmount(val, currency) {
    const num = Number(val) || 0;
    const sym = CURRENCY_SYMBOLS[currency] || "";
    const decimals = currency === "USD" || currency === "EUR" ? (num < 100 ? 1 : 0) : 0;
    const formatted = decimals > 0 ? num.toFixed(decimals) : Math.round(num).toLocaleString("ko-KR");
    return `${sym}${formatted}`;
  }

  function recalculateForeignExpenses() {
    const rates = getExchangeRates();
    state.expenses.forEach((exp) => {
      if (exp.originalCurrency && exp.originalCurrency !== "KRW" && Number(exp.originalAmount) > 0) {
        exp.amount = convertCurrencyToKRW(exp.originalAmount, exp.originalCurrency, rates);
      }
    });
  }

  function guessDefaultCashCurrency() {
    const text = `${state.flight?.arrival || ""} ${state.aiItinerary?.city || ""} ${state.hotels?.city || ""}`.toLowerCase();
    if (/일본|도쿄|오사카|교토|후쿠오카|삿포로|오키나와|나고야|기타큐슈|nrt|hnd|kix|fuk|cts|oka|kkj|ngo/.test(text)) return "JPY";
    if (/미국|하와이|괌|사이판|뉴욕|로스앤젤레스|샌프란|시애틀|라스베|jfk|lax|hnl|gum|sfo|sea/.test(text)) return "USD";
    if (/유럽|프랑스|파리|이탈리아|로마|스페인|바르셀|마드리드|독일|프랑크푸|cdg|fco|mxp|bcn|mad|fra/.test(text)) return "EUR";
    if (/대만|타이베이|가오슝|tpe|tsa|khh/.test(text)) return "TWD";
    if (/베트남|다낭|나트랑|하노이|호치민|푸꾸옥|dad|cxr|han|sgn|pqc/.test(text)) return "VND";
    if (/태국|방콕|푸켓|치앙마이|bkk|hkt|cnx/.test(text)) return "THB";
    return state.cashTargetCurrency || "JPY";
  }

  function renderExchangeRateBar() {
    const rates = getExchangeRates();
    const isExpanded = Boolean(state.exchangeRatesExpanded);
    el.exchangeRateBody.hidden = !isExpanded;
    el.exchangeRateToggleBtn.setAttribute("aria-expanded", isExpanded ? "true" : "false");
    el.exchangeRateToggleChevron.textContent = isExpanded ? "접기 ▲" : "펼치기 ▼";

    if (document.activeElement !== el.rateJpyInput) el.rateJpyInput.value = String(rates.JPY);
    if (document.activeElement !== el.rateUsdInput) el.rateUsdInput.value = String(rates.USD);
    if (document.activeElement !== el.rateEurInput) el.rateEurInput.value = String(rates.EUR);
    if (document.activeElement !== el.rateTwdInput) el.rateTwdInput.value = String(rates.TWD);
    if (document.activeElement !== el.rateVndInput) el.rateVndInput.value = String(rates.VND);
    if (document.activeElement !== el.rateThbInput) el.rateThbInput.value = String(rates.THB);

    if (state.exchangeRatesUpdatedAt) {
      el.exchangeRateStatusText.textContent = `기준 환율 적용 중 (갱신: ${state.exchangeRatesUpdatedAt})`;
    } else {
      el.exchangeRateStatusText.textContent = "기본 기준 환율 적용 중 (직접 수정 또는 최신 환율 불러오기 가능)";
    }
  }

  function calculateCashNeedSummary() {
    const adults = getCurrentAdults();
    const rates = getExchangeRates();
    let cashOnlySum = 0;
    let cashPreferredSum = 0;
    Object.values(state.schedulesByDay || {}).forEach((dayItems) => {
      if (!Array.isArray(dayItems)) return;
      dayItems.forEach((it) => {
        const unitCash = Number(it.estimatedCashPerPersonKRW) || 0;
        if (unitCash <= 0) return;
        if (it.paymentType === "cash_only") {
          cashOnlySum += Math.round(unitCash * adults);
        } else if (it.paymentType === "cash_preferred") {
          cashPreferredSum += Math.round(unitCash * adults);
        }
      });
    });

    // 수동 등록된 현금 지출만 합산하여 자동 등록 항목(meal_, admission_ 등)과의 중복 합산 방지
    let manualCashSum = 0;
    state.expenses.forEach((exp) => {
      if (!exp.source && exp.paymentMethod === "cash") {
        manualCashSum += Number(exp.amount) || 0;
      }
    });

    const baseCash = cashOnlySum + cashPreferredSum + manualCashSum;
    const includeBuffer = state.includeCashBuffer !== false;
    const bufferAmount = includeBuffer ? Math.round(baseCash * 0.15) : 0;
    const totalRecommended = baseCash + bufferAmount;
    const targetCurrency =
      currentMode === "domestic"
        ? "KRW"
        : state.cashTargetCurrencyManual
          ? (state.cashTargetCurrency || "JPY")
          : guessDefaultCashCurrency();

    return {
      adults,
      rates,
      cashOnlySum,
      cashPreferredSum,
      manualCashSum,
      baseCash,
      includeBuffer,
      bufferAmount,
      totalKRW: totalRecommended,
      perPersonKRW: Math.round(totalRecommended / adults),
      targetCurrency,
    };
  }

  function renderCashCalculator() {
    const isPerPersonMode = state.expenseSplitMode === "per_person";
    const isDomestic = currentMode === "domestic";
    const summary = calculateCashNeedSummary();
    const {
      adults,
      rates,
      cashOnlySum,
      cashPreferredSum,
      manualCashSum,
      includeBuffer,
      bufferAmount,
      totalKRW: totalRecommended,
      targetCurrency,
    } = summary;

    el.cashBufferCheckbox.checked = includeBuffer;

    const divFactor = isPerPersonMode ? adults : 1;
    const shownCashOnly = Math.round(cashOnlySum / divFactor);
    const shownCashPref = Math.round(cashPreferredSum / divFactor);
    const shownManual = Math.round(manualCashSum / divFactor);
    const shownBuffer = Math.round(bufferAmount / divFactor);
    const shownTotal = Math.round(totalRecommended / divFactor);

    el.cashCalcTitle.textContent = isDomestic
      ? "💵 현금 지출 · 준비금 요약"
      : "💵 현금 · 환전 필요 금액 계산기";

    el.cashCalcTotalKRW.textContent = formatCurrency(shownTotal);
    if (isPerPersonMode) {
      el.cashCalcPerPersonSub.textContent = `1인당 권장 현금 (전체 ${formatCurrency(totalRecommended)})`;
      el.cashCalcPerPersonSub.hidden = false;
    } else {
      el.cashCalcPerPersonSub.hidden = true;
    }

    el.cashOnlySumText.textContent = formatCurrency(shownCashOnly);
    el.cashPreferredSumText.textContent = formatCurrency(shownCashPref);
    el.cashManualSumText.textContent = formatCurrency(shownManual);
    el.cashBufferAmountText.textContent = formatCurrency(shownBuffer);

    if (isDomestic) {
      el.cashCalcTargetCurrency.hidden = true;
      el.cashCalcForeignAmount.hidden = true;
    } else {
      state.cashTargetCurrency = targetCurrency;
      el.cashCalcTargetCurrency.value = targetCurrency;
      el.cashCalcTargetCurrency.hidden = false;
      const converted = convertKRWToCurrency(shownTotal, targetCurrency, rates);
      el.cashCalcForeignAmount.textContent = `약 ${formatForeignBadgeAmount(converted, targetCurrency)} ${targetCurrency}`;
      el.cashCalcForeignAmount.hidden = false;
    }
  }

  // 렌더링: 경비 기록장
  function renderExpenses() {
    renderExchangeRateBar();
    const totalAmount = state.expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const adults = getCurrentAdults();
    const splitMode = state.expenseSplitMode === "per_person" ? "per_person" : "total";
    const isPerPersonMode = splitMode === "per_person";

    el.expenseModeTotalBtn.classList.toggle("is-active", !isPerPersonMode);
    el.expenseModeTotalBtn.setAttribute("aria-pressed", !isPerPersonMode ? "true" : "false");
    el.expenseModePerPersonBtn.classList.toggle("is-active", isPerPersonMode);
    el.expenseModePerPersonBtn.setAttribute("aria-pressed", isPerPersonMode ? "true" : "false");
    el.expenseSplitRatioText.textContent = `1/${adults}`;

    el.expenseCount.textContent = `${state.expenses.length}건`;

    if (isPerPersonMode) {
      const splitTotal = Math.round(totalAmount / adults);
      el.expenseSummaryLabel.textContent = `1인당 정산 총액 (1/${adults})`;
      el.expenseTotal.textContent = formatCurrency(splitTotal);
      el.expenseTotalSub.textContent = `(전체 ${formatCurrency(totalAmount)})`;
      el.expenseTotalSub.hidden = false;
      el.expensePerPersonRow.hidden = true;
    } else {
      el.expenseSummaryLabel.textContent = "총 지출액";
      el.expenseTotal.textContent = formatCurrency(totalAmount);
      el.expenseTotalSub.hidden = true;

      if (adults >= 2) {
        const perPerson = Math.round(totalAmount / adults);
        el.expensePerPersonLabel.textContent = `1인당 예상 경비 (${adults}명)`;
        el.expensePerPersonAmount.textContent = `약 ${formatCurrency(perPerson)}`;
        el.expensePerPersonRow.hidden = false;
      } else {
        el.expensePerPersonRow.hidden = true;
      }
    }

    // 카테고리별 합계 렌더링
    const categoryOrder = ["교통·항공", "숙박", "식비", "관광·입장료", "관광·쇼핑", "기타"];
    const totalsByCat = new Map();
    state.expenses.forEach((item) => {
      const cat = inferExpenseCategory(item);
      totalsByCat.set(cat, (totalsByCat.get(cat) || 0) + (Number(item.amount) || 0));
    });

    el.expenseCategoryBreakdown.innerHTML = "";
    const activeCats = categoryOrder.filter((cat) => (totalsByCat.get(cat) || 0) > 0);
    if (activeCats.length > 0) {
      el.expenseCategoryBreakdown.hidden = false;
      activeCats.forEach((cat) => {
        const catTotal = totalsByCat.get(cat) || 0;
        const chip = document.createElement("div");
        chip.className = "expense-category-chip";

        const labelSpan = document.createElement("span");
        labelSpan.className = "expense-category-chip-label";
        labelSpan.textContent = cat;

        const valWrap = document.createElement("div");
        valWrap.className = "expense-category-chip-val";

        const mainStrong = document.createElement("strong");
        mainStrong.textContent = isPerPersonMode
          ? formatCurrency(Math.round(catTotal / adults))
          : formatCurrency(catTotal);
        valWrap.appendChild(mainStrong);

        if (isPerPersonMode) {
          const subSpan = document.createElement("span");
          subSpan.textContent = `전체 ${formatCurrency(catTotal)}`;
          valWrap.appendChild(subSpan);
        }

        chip.append(labelSpan, valWrap);
        el.expenseCategoryBreakdown.appendChild(chip);
      });
    } else {
      el.expenseCategoryBreakdown.hidden = true;
    }

    el.expenseFilterBtns.forEach((btn) => {
      const filterVal = btn.getAttribute("data-expense-filter") || "all";
      const isSelected = filterVal === activeExpenseCategoryFilter;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    });

    el.expenseList.innerHTML = "";

    if (state.expenses.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "지출 내역을 입력하면 총 지출액이 자동으로 합산됩니다.";
      el.expenseList.appendChild(empty);
      renderCashCalculator();
      return;
    }

    const filteredExpenses = state.expenses.filter((item) => {
      if (activeExpenseCategoryFilter === "all") return true;
      const cat = inferExpenseCategory(item);
      if (activeExpenseCategoryFilter === "기타") {
        return cat === "기타" || cat === "관광·쇼핑";
      }
      return cat === activeExpenseCategoryFilter;
    });

    if (filteredExpenses.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = `'${activeExpenseCategoryFilter}' 카테고리에 등록된 경비가 없습니다.`;
      el.expenseList.appendChild(empty);
      renderCashCalculator();
      return;
    }

    filteredExpenses.forEach((item) => {
      const rawAmount = Number(item.amount) || 0;
      const cat = inferExpenseCategory(item);

      const li = document.createElement("li");
      li.className = "expense-item";

      const leftDiv = document.createElement("div");
      leftDiv.className = "expense-item-left";

      const topRow = document.createElement("div");
      topRow.className = "expense-item-top";

      const catBadge = document.createElement("span");
      catBadge.className = `expense-cat-badge ${getExpenseCategoryBadgeClass(cat)}`.trim();
      catBadge.textContent = cat;

      topRow.appendChild(catBadge);

      if (item.paymentMethod === "cash" || item.paymentMethod === "card") {
        const payBadge = document.createElement("span");
        payBadge.className = "expense-paymethod-badge" + (item.paymentMethod === "cash" ? " is-cash" : "");
        payBadge.textContent = item.paymentMethod === "cash" ? "💵 현금" : "💳 카드";
        topRow.appendChild(payBadge);
      }

      const titleSpan = document.createElement("span");
      titleSpan.className = "expense-item-title";
      titleSpan.textContent = item.title;

      topRow.appendChild(titleSpan);
      leftDiv.appendChild(topRow);

      const rightDiv = document.createElement("div");
      rightDiv.className = "expense-item-right";

      const amountWrap = document.createElement("div");
      amountWrap.className = "expense-item-amount-wrap";

      const hasForeign =
        item.originalCurrency &&
        item.originalCurrency !== "KRW" &&
        Number(item.originalAmount) > 0;
      const foreignText = hasForeign
        ? `${formatForeignBadgeAmount(item.originalAmount, item.originalCurrency)}`
        : "";

      const amountSpan = document.createElement("span");
      amountSpan.className = "expense-item-amount";
      if (isPerPersonMode) {
        amountSpan.textContent = formatCurrency(Math.round(rawAmount / adults));
      } else {
        amountSpan.textContent = hasForeign
          ? `${foreignText} (약 ${formatCurrency(rawAmount)})`
          : formatCurrency(rawAmount);
      }
      amountWrap.appendChild(amountSpan);

      if (isPerPersonMode) {
        const subAmount = document.createElement("span");
        subAmount.className = "expense-item-total-sub";
        subAmount.textContent = hasForeign
          ? `(전체 ${foreignText} · ${formatCurrency(rawAmount)})`
          : `(전체 ${formatCurrency(rawAmount)})`;
        amountWrap.appendChild(subAmount);
      }

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "icon-btn";
      removeBtn.setAttribute("aria-label", `${item.title} 경비 삭제`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => deleteExpense(item.id));

      rightDiv.appendChild(amountWrap);
      rightDiv.appendChild(removeBtn);

      li.appendChild(leftDiv);
      li.appendChild(rightDiv);
      el.expenseList.appendChild(li);
    });
    renderCashCalculator();
  }

  function extractAirportCode(rawValue) {
    if (typeof rawValue !== "string") return "";
    const trimmed = rawValue.trim();
    const leadingMatch = trimmed.match(/^([A-Za-z]{3})(?:\b|\s|-|$)/);
    if (leadingMatch) return leadingMatch[1].toUpperCase();
    const parenMatch = trimmed.match(/\(([A-Za-z]{3})\)/);
    return parenMatch ? parenMatch[1].toUpperCase() : "";
  }

  function getCurrentAdults() {
    const parsedFromState = Number(state.adults);
    if (!Number.isNaN(parsedFromState) && parsedFromState >= 1) {
      return Math.max(1, Math.min(8, Math.round(parsedFromState)));
    }
    const textMatch = String(el.adultsValue?.textContent || "").match(/\d+/);
    const parsedFromDom = textMatch ? Number(textMatch[0]) : 1;
    return Math.max(1, Math.min(8, Math.round(parsedFromDom || 1)));
  }

  function buildFlightSearchUrl(provider, depCode, arrCode, startDate, endDate, adultsCount = getCurrentAdults()) {
    const adults = Math.max(1, Math.min(8, Math.round(Number(adultsCount) || 1)));
    const startCompact = startDate.replace(/-/g, "");
    const endCompact = endDate.replace(/-/g, "");
    const startShort = startCompact.slice(2);
    const endShort = endCompact.slice(2);

    if (provider === "google") {
      return `https://www.google.com/travel/flights?q=Flights+to+${arrCode}+from+${depCode}+on+${startDate}+through+${endDate}+${adults}+adults&hl=ko&curr=KRW`;
    }
    if (provider === "skyscanner") {
      return `https://www.skyscanner.co.kr/transport/flights/${depCode.toLowerCase()}/${arrCode.toLowerCase()}/${startShort}/${endShort}/?adultsv2=${adults}&adults=${adults}&cabinclass=economy&children=0&infants=0&rtn=1`;
    }
    if (provider === "naver") {
      return `https://flight.naver.com/flights/international/${depCode}-${arrCode}-${startCompact}/${arrCode}-${depCode}-${endCompact}?adult=${adults}&fareType=Y`;
    }
    return "";
  }

  function syncFlightExpense() {
    const { price, airline } = state.flight;
    if (price === null || price === undefined || Number.isNaN(Number(price))) return;

    const expenseTitle = airline.trim() ? `항공권 (${airline.trim()})` : "항공권";
    const existing = state.expenses.find((item) => item.source === "flight");

    if (existing) {
      existing.category = "교통·항공";
      existing.title = expenseTitle;
      existing.amount = Math.round(Number(price));
    } else {
      state.expenses.push({
        id: generateId(),
        category: "교통·항공",
        title: expenseTitle,
        amount: Math.round(Number(price)),
        source: "flight",
      });
    }
  }

  // 렌더링: 항공권 조회 및 확정
  function renderFlight() {
    const { flight } = state;

    if (el.departureAirport.value !== flight.departure) {
      el.departureAirport.value = flight.departure;
    }
    if (el.arrivalAirport.value !== flight.arrival) {
      el.arrivalAirport.value = flight.arrival;
    }

    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    const adults = Math.max(1, Math.min(8, Number(state.adults) || 1));
    if (start && end) {
      el.flightDateSummary.textContent = `${state.startDate} ~ ${state.endDate} · 성인 ${adults}명 기준 자동 연동`;
    } else {
      el.flightDateSummary.textContent = `상단에서 출발일과 도착일을 입력하면 자동 연동됩니다. (현재 성인 ${adults}명)`;
    }

    const showConfirmed = Boolean(flight.confirmed) && !isEditingFlight;
    el.flightStatusPill.textContent = flight.confirmed ? "확정 완료" : "미확정";
    el.flightStatusPill.classList.toggle("is-confirmed", Boolean(flight.confirmed));

    el.confirmedFlightBox.hidden = !showConfirmed;
    el.flightConfirmForm.hidden = showConfirmed;
    el.cancelFlightEditBtn.hidden = !(flight.confirmed && isEditingFlight);

    if (showConfirmed) {
      const depCode = extractAirportCode(flight.departure) || "출발";
      const arrCode = extractAirportCode(flight.arrival) || "도착";
      el.confirmedRouteBadge.textContent = `${depCode} → ${arrCode}`;
      el.confirmedAirlineText.textContent = flight.airline.trim() || "항공사 미입력";

      el.confirmedOutboundText.textContent = flight.outboundTime.trim()
        ? `가는 편 ${flight.outboundTime.trim()}`
        : "가는 편 시간 미입력";
      el.confirmedInboundText.textContent = flight.inboundTime.trim()
        ? `오는 편 ${flight.inboundTime.trim()}`
        : "오는 편 시간 미입력";

      if (flight.price !== null) {
        if (adults >= 2) {
          el.confirmedPriceText.textContent = `${adults}명 총 ${formatCurrency(flight.price)}`;
          el.confirmedPricePerPerson.textContent = `1인 약 ${formatCurrency(Math.round(flight.price / adults))}`;
          el.confirmedPricePerPerson.hidden = false;
        } else {
          el.confirmedPriceText.textContent = formatCurrency(flight.price);
          el.confirmedPricePerPerson.hidden = true;
        }
      } else {
        el.confirmedPriceText.textContent = "금액 미입력";
        el.confirmedPricePerPerson.hidden = true;
      }

      if (flight.googleFlightsUrl && /^https?:\/\//i.test(flight.googleFlightsUrl)) {
        el.confirmedGoogleFlightsLink.href = flight.googleFlightsUrl;
        el.confirmedGoogleFlightsLink.hidden = false;
      } else {
        el.confirmedGoogleFlightsLink.removeAttribute("href");
        el.confirmedGoogleFlightsLink.hidden = true;
      }
    } else {
      if (document.activeElement !== el.flightAirline) {
        el.flightAirline.value = flight.airline || "";
      }
      if (document.activeElement !== el.flightOutboundTime) {
        el.flightOutboundTime.value = flight.outboundTime || "";
      }
      if (document.activeElement !== el.flightInboundTime) {
        el.flightInboundTime.value = flight.inboundTime || "";
      }
      if (document.activeElement !== el.flightPrice) {
        el.flightPrice.value = flight.price !== null ? String(flight.price) : "";
      }
    }
    updateSectionCollapseUI("flight");

    if (flight.aiResult && Array.isArray(flight.aiResult.recommendations) && flight.aiResult.recommendations.length > 0) {
      renderAiRecommendations(flight.aiResult, { preserveCollapsed: true });
    } else {
      el.aiResultsWrap.hidden = true;
      el.aiRecommendList.innerHTML = "";
    }
  }

  function extractCityNameFromAirport(rawAirport) {
    const code = extractAirportCode(rawAirport);
    if (code) {
      const found = WORLD_AIRPORTS.find((a) => a.code === code);
      if (found && found.nameKo) {
        return found.nameKo.split(/\s+/)[0];
      }
    }
    if (typeof rawAirport === "string") {
      const afterDash = rawAirport.includes("-") ? rawAirport.split("-").slice(1).join("-") : rawAirport;
      const cleaned = afterDash.replace(/\(.*?\)/g, "").trim();
      return cleaned ? cleaned.split(/\s+/)[0] : "";
    }
    return "";
  }

  function getDefaultBaseCity() {
    if (currentMode === "domestic") {
      const dom = state.domesticTransport || defaultDomesticTransportState();
      const domDest =
        (dom.tab === "car" && dom.carDest) ||
        (dom.tab === "train" && dom.trainDest.replace(/역$/, "")) ||
        (dom.tab === "bus" && dom.busDest.replace(/(고속|시외)?터미널$/, "")) ||
        (dom.tab === "domestic_flight" && extractCityNameFromAirport(dom.flightDest)) ||
        dom.carDest ||
        "";
      return (domDest || state.hotels.city || state.aiItinerary.city || "").trim();
    }
    return (
      extractCityNameFromAirport(state.flight.arrival) ||
      state.hotels.city ||
      state.aiItinerary.city ||
      ""
    ).trim();
  }

  function getLocationForNightKey(key) {
    const saved = state.hotels.locationsByKey?.[key];
    if (typeof saved === "string" && saved.trim()) {
      return saved;
    }
    return getDefaultBaseCity();
  }

  function syncCityFromArrivalAirport() {
    const detected = extractCityNameFromAirport(state.flight.arrival);
    if (!detected) return;
    if (!state.aiItinerary.city || state.aiItinerary.city === lastAutoCity) {
      state.aiItinerary.city = detected;
    }
    if (!state.hotels.city || state.hotels.city === lastAutoCity) {
      state.hotels.city = detected;
    }
    Object.keys(state.hotels.locationsByKey || {}).forEach((k) => {
      if (state.hotels.locationsByKey[k] === lastAutoCity) {
        state.hotels.locationsByKey[k] = detected;
      }
    });
    lastAutoCity = detected;
  }

  function renderAiItineraryPanel() {
    const adults = getCurrentAdults();
    if (document.activeElement !== el.aiItineraryCity) {
      el.aiItineraryCity.value = state.aiItinerary.city || "";
    }
    if (document.activeElement !== el.aiExtraRequest) {
      el.aiExtraRequest.value = state.aiItinerary.extraRequest || "";
    }

    // 동행 성격 자동 연동 (1명: 혼자 여행, 2명 이상: 커플/친구/가족)
    const options = Array.from(el.aiCompanionSelect.options);
    if (adults === 1) {
      state.aiItinerary.companionType = "혼자 여행";
      options.forEach((opt) => {
        opt.disabled = opt.value !== "혼자 여행";
      });
    } else {
      options.forEach((opt) => {
        opt.disabled = opt.value === "혼자 여행";
      });
      if (state.aiItinerary.companionType === "혼자 여행" || !state.aiItinerary.companionType) {
        state.aiItinerary.companionType = "커플";
      }
    }
    el.aiCompanionSelect.value = state.aiItinerary.companionType;
    el.aiTransportSelect.value = state.aiItinerary.transport || "대중교통·도보";
    el.aiLodgingMoveSelect.value = state.aiItinerary.lodgingMoveStyle || "auto";
    el.aiIncludePackingCheckbox.checked = Boolean(state.aiItinerary.includePacking);

    const selectedStyles = new Set(state.aiItinerary.styles || []);
    el.aiStyleTags.forEach((btn) => {
      const styleName = btn.getAttribute("data-style");
      btn.classList.toggle("is-selected", selectedStyles.has(styleName));
    });

    // 확정 숙소 + 미확정 밤 자동 배정 연동 배지
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    const totalNights = start && end ? Math.max(0, getTotalDays() - 1) : 0;

    if (totalNights === 0) {
      el.aiLodgingSyncStatus.textContent = "출발일·도착일 선택 후 확정 숙소는 고정 반영되고, 미확정 박은 AI가 최적 숙박 지역을 자동 배정합니다.";
    } else if (state.hotels.confirmedByKey?.all?.name) {
      el.aiLodgingSyncStatus.textContent = `확정 고정: 전체 ${totalNights}박 (${state.hotels.confirmedByKey.all.name}) 기준으로 동선을 구성합니다.`;
    } else {
      const confirmedParts = [];
      const unconfirmedNights = [];
      for (let n = 1; n <= totalNights; n += 1) {
        const conf = state.hotels.confirmedByKey?.[String(n)];
        if (conf && conf.name) {
          confirmedParts.push(`${n}박(${conf.name})`);
        } else {
          unconfirmedNights.push(`${n}박`);
        }
      }
      if (confirmedParts.length === 0) {
        el.aiLodgingSyncStatus.textContent = `미확정 전체 ${totalNights}박: AI가 권역 동선에 맞춰 박별 최적 숙박 지역을 자동 배정해 숙소 카드에 채워 넣습니다.`;
      } else if (unconfirmedNights.length === 0) {
        el.aiLodgingSyncStatus.textContent = `전체 확정 고정: ${confirmedParts.join(", ")} 기준으로 동선을 구성합니다.`;
      } else {
        el.aiLodgingSyncStatus.textContent = `확정 고정: ${confirmedParts.join(", ")} · 미확정 ${unconfirmedNights.join("·")}은 AI가 최적 숙박 지역 자동 배정`;
      }
    }
  }

  function getHotelNightSlots() {
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    if (!start || !end) return [];
    const totalDays = getTotalDays();
    const nightsCount = totalDays - 1;
    if (nightsCount < 1) return [];

    if (state.hotels.wholeStayMode) {
      return [
        {
          key: "all",
          nightNum: 1,
          nightsCount,
          label: `전체 ${nightsCount}박`,
          shortLabel: `전체 ${nightsCount}박`,
          checkInDate: state.startDate,
          checkOutDate: state.endDate,
          dateRangeText: `${state.startDate} ~ ${state.endDate} (${nightsCount}박)`,
        },
      ];
    }

    const slots = [];
    for (let n = 1; n <= nightsCount; n += 1) {
      const checkInObj = addDays(start, n - 1);
      const checkOutObj = addDays(start, n);
      const checkInDate = toIsoDate(checkInObj);
      const checkOutDate = toIsoDate(checkOutObj);
      slots.push({
        key: String(n),
        nightNum: n,
        nightsCount: 1,
        label: `${n}박 차`,
        shortLabel: `${checkInObj.getMonth() + 1}/${checkInObj.getDate()}~${checkOutObj.getMonth() + 1}/${checkOutObj.getDate()}`,
        checkInDate,
        checkOutDate,
        dateRangeText: `${checkInDate} ~ ${checkOutDate} (1박)`,
      });
    }
    return slots;
  }

  function getAutoDefaultRooms(adults = getCurrentAdults()) {
    const safeAdults = Math.max(1, Math.min(8, Number(adults) || 1));
    return Math.max(1, Math.min(4, Math.ceil(safeAdults / 2)));
  }

  function getDefaultRooms() {
    if (state.hotels?.defaultRoomsManual) {
      const manual = Number(state.hotels.defaultRoomCount ?? state.hotels.defaultRooms);
      if (Number.isInteger(manual) && manual >= 1 && manual <= 4) {
        return manual;
      }
    }
    return getAutoDefaultRooms();
  }

  function getRoomsForNightKey(nightKey) {
    const key = String(nightKey || state.hotels?.activeNightKey || "1");
    const override = Number(state.hotels?.roomsByKey?.[key]);
    if (Number.isInteger(override) && override >= 1 && override <= 4) {
      return override;
    }
    return getDefaultRooms();
  }

  function formatHotelOccupancyBadge(adults, rooms, scopeLabel = "") {
    const safeAdults = Math.max(1, Math.min(8, Number(adults) || 1));
    const safeRooms = Math.max(1, Math.min(4, Number(rooms) || 1));
    const ratio = safeAdults / safeRooms;
    const perRoomText = Number.isInteger(ratio) ? String(ratio) : ratio.toFixed(1);
    const prefix = scopeLabel ? `현재 ${scopeLabel}: ` : "";
    return `${prefix}성인 ${safeAdults}명 · ${safeRooms}객실 (1실당 약 ${perRoomText}명)`;
  }

  function computeConsecutiveStayGroups(slots) {
    if (!Array.isArray(slots) || slots.length === 0) return [];
    const groups = [];
    slots.forEach((slot) => {
      const rawArea = getLocationForNightKey(slot.key).trim();
      const normArea = rawArea.replace(/\s+/g, " ").toLowerCase();
      const prev = groups[groups.length - 1];
      if (prev && normArea && prev.normArea === normArea) {
        prev.keys.push(slot.key);
        prev.nights.push(slot.nightNum);
        prev.checkOutDate = slot.checkOutDate;
        prev.nightsCount += 1;
      } else {
        groups.push({
          area: rawArea,
          normArea,
          keys: [slot.key],
          nights: [slot.nightNum],
          checkInDate: slot.checkInDate,
          checkOutDate: slot.checkOutDate,
          nightsCount: 1,
        });
      }
    });

    return groups.map((g) => {
      const isConsecutiveGroup = g.nightsCount >= 2;
      const firstN = g.nights[0];
      const lastN = g.nights[g.nights.length - 1];
      return {
        ...g,
        isConsecutiveGroup,
        label: isConsecutiveGroup ? `${firstN}~${lastN}박 차 (${g.nightsCount}연박)` : `${firstN}박 차`,
        dateRangeText: `${g.checkInDate} ~ ${g.checkOutDate} (${g.nightsCount}박)`,
        cacheKey: isConsecutiveGroup ? `group_${g.keys[0]}_${g.keys[g.keys.length - 1]}` : g.keys[0],
      };
    });
  }

  function getEffectiveHotelTarget(slots, activeSlot) {
    if (!activeSlot) return null;
    if (state.hotels.wholeStayMode || activeSlot.key === "all") {
      return {
        ...activeSlot,
        keys: [activeSlot.key],
        nights: [activeSlot.nightNum || 1],
        nightsCount: activeSlot.nightsCount || Math.max(1, getTotalDays() - 1),
        area: getLocationForNightKey("all").trim(),
        isConsecutiveGroup: false,
        inMultiNightGroup: false,
        cacheKey: "all",
        group: null,
      };
    }

    const groups = computeConsecutiveStayGroups(slots);
    const matchedGroup = groups.find((g) => g.keys.includes(activeSlot.key)) || null;
    const inMultiNightGroup = Boolean(matchedGroup && matchedGroup.isConsecutiveGroup);

    if (inMultiNightGroup && !state.hotels.splitConsecutiveStay) {
      return {
        key: activeSlot.key,
        keys: [...matchedGroup.keys],
        nights: [...matchedGroup.nights],
        nightNum: matchedGroup.nights[0],
        nightsCount: matchedGroup.nightsCount,
        label: matchedGroup.label,
        checkInDate: matchedGroup.checkInDate,
        checkOutDate: matchedGroup.checkOutDate,
        dateRangeText: matchedGroup.dateRangeText,
        area: matchedGroup.area,
        isConsecutiveGroup: true,
        inMultiNightGroup: true,
        cacheKey: matchedGroup.cacheKey,
        group: matchedGroup,
      };
    }

    return {
      ...activeSlot,
      keys: [activeSlot.key],
      nights: [activeSlot.nightNum],
      nightsCount: 1,
      area: getLocationForNightKey(activeSlot.key).trim(),
      isConsecutiveGroup: false,
      inMultiNightGroup,
      cacheKey: activeSlot.key,
      group: matchedGroup,
    };
  }

  function buildHotelSearchUrl(provider, city, checkIn, checkOut, adults, concept, rooms = 1) {
    const safeAdults = Math.max(1, Math.min(8, Number(adults) || 1));
    const safeRooms = Math.max(1, Math.min(4, Number(rooms) || 1));
    const cleanCity = String(city || "")
      .replace(/[·,/|()]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const cleanConcept = String(concept || "").trim();
    const qCity = encodeURIComponent(cleanCity);
    let los = 1;
    if (checkIn && checkOut) {
      const inMs = new Date(`${checkIn}T00:00:00`).getTime();
      const outMs = new Date(`${checkOut}T00:00:00`).getTime();
      if (Number.isFinite(inMs) && Number.isFinite(outMs) && outMs > inMs) {
        los = Math.max(1, Math.round((outMs - inMs) / 86400000));
      }
    }

    if (provider === "google") {
      const googleBase = cleanCity.includes("호텔") ? cleanCity : `${cleanCity} 호텔`;
      const googleQuery = `${googleBase}${cleanConcept ? ` ${cleanConcept}` : ""}`.trim();
      const params = new URLSearchParams({
        q: googleQuery,
        hl: "ko",
        curr: "KRW",
      });
      if (checkIn) params.set("checkin", checkIn);
      if (checkOut) params.set("checkout", checkOut);
      params.set("adults", String(safeAdults));
      params.set("rooms", String(safeRooms));
      return `https://www.google.com/travel/hotels?${params.toString()}`;
    }
    if (provider === "agoda") {
      const params = new URLSearchParams({
        textToSearch: cleanCity,
        checkIn: checkIn || "",
        checkOut: checkOut || "",
        los: String(los),
        rooms: String(safeRooms),
        adults: String(safeAdults),
        children: "0",
        currencyCode: "KRW",
      });
      return `https://www.agoda.com/ko-kr/search?${params.toString()}`;
    }
    if (provider === "booking") {
      const params = new URLSearchParams({
        ss: cleanCity,
        checkin: checkIn || "",
        checkout: checkOut || "",
        group_adults: String(safeAdults),
        no_rooms: String(safeRooms),
        group_children: "0",
        selected_currency: "KRW",
      });
      return `https://www.booking.com/searchresults.ko.html?${params.toString()}`;
    }
    if (provider === "naver_hotel") {
      return `https://hotels.naver.com/hotels?q=${qCity}`;
    }
    if (provider === "yeogi") {
      return `https://www.yeogi.com/domestic-accommodations?keyword=${qCity}`;
    }
    if (provider === "yanolja") {
      return `https://www.yanolja.com/search/${qCity}`;
    }
    return "";
  }

  function applyParkingBadgeStyle(badgeEl, parkingLabel) {
    badgeEl.textContent = parkingLabel || "주차 확인 필요";
    badgeEl.classList.remove("is-free", "is-paid");
    if (parkingLabel === "무료 주차") badgeEl.classList.add("is-free");
    else if (parkingLabel === "주차 가능") badgeEl.classList.add("is-paid");
  }

  function syncHotelExpense(nightKey, slotLabel, hotelName, totalPrice, staysTotalNights = 1) {
    if (totalPrice === null || totalPrice === undefined || Number.isNaN(Number(totalPrice))) return;
    // 전체 통합 모드 vs 박별 모드 간 경비 중복 합산 방지
    if (nightKey === "all") {
      state.expenses = state.expenses.filter(
        (item) => !(typeof item.source === "string" && /^hotel_\d+$/.test(item.source))
      );
    } else {
      state.expenses = state.expenses.filter((item) => item.source !== "hotel_all");
    }

    const sourceKey = `hotel_${nightKey}`;
    const prefix = nightKey === "all" ? "숙박 전체" : `숙박 ${nightKey}박 차`;
    const stayTag = Number(staysTotalNights) >= 2 && nightKey !== "all" ? ` · ${staysTotalNights}연박 균등배분` : "";
    const title = hotelName.trim() ? `${prefix} (${hotelName.trim()}${stayTag})` : `${prefix} (${slotLabel})`;
    const existing = state.expenses.find((item) => item.source === sourceKey);

    if (existing) {
      existing.category = "숙박";
      existing.title = title;
      existing.amount = Math.round(Number(totalPrice));
    } else {
      state.expenses.push({
        id: generateId(),
        category: "숙박",
        title,
        amount: Math.round(Number(totalPrice)),
        source: sourceKey,
      });
    }
  }

  function setHotelResultsCollapsed(key, collapsed) {
    hotelCollapsedByKey[key] = Boolean(collapsed);
    const isCollapsed = hotelCollapsedByKey[key];
    el.hotelRecommendList.hidden = isCollapsed;
    el.hotelResultsWrap.classList.toggle("is-collapsed", isCollapsed);
    el.hotelResultsToggleBtn.textContent = isCollapsed ? "추천 목록 펼치기 ▼" : "목록 접기 ▲";
    el.hotelResultsToggleBtn.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
  }

  function syncConfirmedHotelToSchedules(nightKeysOrKey, hotelName, areaHint = "") {
    const trimmedName = String(hotelName || "").trim();
    if (!trimmedName) return 0;

    const totalDays = getTotalDays();
    const totalNights = Math.max(0, totalDays - 1);
    if (totalNights < 1) return 0;

    const rawKeys = Array.isArray(nightKeysOrKey) ? nightKeysOrKey : [nightKeysOrKey];
    const targetNightSet = new Set();
    rawKeys.forEach((k) => {
      if (k === "all") {
        for (let n = 1; n <= totalNights; n += 1) targetNightSet.add(n);
      } else {
        const parsed = Number(k);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= totalNights) {
          targetNightSet.add(parsed);
        }
      }
    });
    const targetNights = Array.from(targetNightSet).sort((a, b) => a - b);
    if (targetNights.length === 0) return 0;

    const knownHotelNames = new Set(
      Object.values(state.hotels?.confirmedByKey || {})
        .map((h) => String(h?.name || "").trim())
        .filter(Boolean)
    );

    const isPlaceholderPlace = (placeText) => {
      const text = String(placeText || "").trim();
      return /^\[추천\s*거점\]/.test(text) || /인근\s*숙소/.test(text);
    };

    const isLodgingItem = (item) => {
      if (!item || typeof item !== "object") return false;
      if (item.lodgingRole === "stay" || item.lodgingRole === "checkout") return true;
      const placeStr = String(item.place || "").trim();
      const mapPlaceStr = String(item.mapPlace || "").trim();
      const memoStr = String(item.memo || "").trim();
      if (isPlaceholderPlace(placeStr)) return true;
      if (knownHotelNames.has(placeStr) || knownHotelNames.has(mapPlaceStr)) return true;
      return /(?:체크인|체크아웃|숙소\s*복귀|숙소\s*출발|짐\s*보관|짐\s*이동|연박\s*숙소)/.test(
        `${placeStr} ${memoStr}`
      );
    };

    const extractLodgingRole = (item, idx, dayNum) => {
      if (item.lodgingRole === "stay" || item.lodgingRole === "checkout") {
        return item.lodgingRole;
      }
      if (dayNum === 1) return "stay";
      const combinedText = `${item.place || ""} ${item.memo || ""}`;
      const timeHour = Number((String(item.time || "").match(/^(\d{1,2}):/) || [])[1]);
      const isMorningTime = Number.isFinite(timeHour) && timeHour < 13;
      const isExplicitStayAction = /체크인|복귀|석식|짐\s*보관/.test(combinedText);
      const isExplicitCheckoutAction =
        /체크아웃|출발|짐\s*이동/.test(item.place) ||
        (/체크아웃/.test(combinedText) && !/체크인\s*전/.test(combinedText));
      if (isExplicitCheckoutAction) return "checkout";
      if (isExplicitStayAction) return "stay";
      return idx === 0 || isMorningTime ? "checkout" : "stay";
    };

    const replaceLodgingPlace = (item) => {
      const raw = String(item.place || "").trim();
      let replaced = raw
        .replace(/^\[추천\s*거점\]\s*.*?(?:인근\s*숙소|추천\s*숙소)\s*/, `${trimmedName} `)
        .replace(/^\[추천\s*거점\]\s*.*$/, trimmedName)
        .trim();
      const suffixMatch = raw.match(/(?:인근\s*숙소|추천\s*숙소)\s*(.+)$/);
      let trailingAction = suffixMatch ? String(suffixMatch[1] || "").trim() : "";

      if (replaced === raw) {
        for (const knownName of knownHotelNames) {
          if (knownName && raw.includes(knownName)) {
            replaced = raw.replace(knownName, trimmedName);
            break;
          }
        }
      }
      if (replaced === raw && areaHint) {
        const escaped = String(areaHint).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        replaced = raw.replace(new RegExp(`${escaped}\\s*(?:인근\\s*숙소|숙소)`), trimmedName).trim();
      }
      if (replaced === raw && /인근\s*숙소/.test(raw)) {
        replaced = trimmedName;
      }
      if (!trailingAction) {
        const actionMatch = raw.match(
          /(체크인(?:\s*및\s*(?:휴식|짐\s*보관))?|숙소\s*복귀(?:\s*및\s*휴식)?|복귀(?:\s*및\s*휴식)?|체크아웃(?:\s*및\s*(?:짐\s*이동|출발))?|출발)$/
        );
        if (actionMatch) trailingAction = actionMatch[1].trim();
      }
      if (replaced === raw && !isPlaceholderPlace(raw)) {
        replaced = trailingAction ? `${trimmedName} ${trailingAction}` : trimmedName;
      }
      return { place: (replaced || trimmedName).trim(), trailingAction };
    };

    let updatedCount = 0;
    const applyUpdate = (item, nightNum, role) => {
      const prevMapPlace = String(item.mapPlace || "").trim();
      const { place: nextPlace, trailingAction } = replaceLodgingPlace(item);
      const changed =
        nextPlace !== item.place ||
        prevMapPlace !== trimmedName ||
        item.lodgingNightKey !== String(nightNum) ||
        item.lodgingRole !== role;
      item.lodgingNightKey = String(nightNum);
      item.lodgingRole = role;
      if (changed) {
        item.place = nextPlace;
        item.mapPlace = trimmedName;
        if (prevMapPlace !== trimmedName) {
          // 숙소명이 바뀐 경우에만 좌표를 초기화해 새 숙소 좌표로 다시 배치
          item.lat = null;
          item.lng = null;
        }
        const oldMemo = String(item.memo || "").trim();
        if (!oldMemo || /추천\s*거점|선정·확정\s*예정|선택·확정\s*예정|확정\s*숙소\s*반영/.test(oldMemo)) {
          item.memo = trailingAction ? `${trailingAction} · 확정 숙소 (${trimmedName})` : `확정 숙소 반영 (${trimmedName})`;
        } else if (trailingAction && !oldMemo.includes(trailingAction)) {
          item.memo = `${trailingAction} · ${oldMemo}`;
        }
        updatedCount += 1;
      }
    };

    // N박 차 숙소는 반드시 Day N의 숙박(체크인·복귀)과 Day N+1의 오전 체크아웃만 1:1 매핑
    targetNights.forEach((nightNum) => {
      const stayItems = state.schedulesByDay?.[String(nightNum)];
      if (Array.isArray(stayItems)) {
        stayItems.forEach((item, idx) => {
          if (!isLodgingItem(item)) return;
          if (item.lodgingNightKey && item.lodgingNightKey !== String(nightNum) && item.lodgingRole === "checkout") {
            return;
          }
          const role = extractLodgingRole(item, idx, nightNum);
          if (role === "stay") {
            applyUpdate(item, nightNum, "stay");
          }
        });
      }

      const nextDayNum = nightNum + 1;
      const nextDayItems = state.schedulesByDay?.[String(nextDayNum)];
      if (Array.isArray(nextDayItems)) {
        nextDayItems.forEach((item, idx) => {
          if (!isLodgingItem(item)) return;
          if (item.lodgingNightKey && item.lodgingNightKey !== String(nightNum) && item.lodgingRole === "stay") {
            return;
          }
          const role = extractLodgingRole(item, idx, nextDayNum);
          if (role === "checkout") {
            applyUpdate(item, nightNum, "checkout");
          }
        });
      }
    });

    // 연속 연박 구간(N박 차와 N+1박 차가 동일 확정 숙소) 중간 날 불필요한 체크아웃·재체크인 정리
    for (let n = 1; n < totalNights; n += 1) {
      const curName = String(state.hotels.confirmedByKey?.[String(n)]?.name || state.hotels.confirmedByKey?.all?.name || "").trim();
      const nextName = String(state.hotels.confirmedByKey?.[String(n + 1)]?.name || state.hotels.confirmedByKey?.all?.name || "").trim();
      if (!curName || !nextName || curName !== nextName) continue;

      const midDayKey = String(n + 1);
      const midItems = state.schedulesByDay?.[midDayKey];
      if (!Array.isArray(midItems) || midItems.length === 0) continue;

      const cleanedMid = [];
      let sawEveningReturn = false;
      midItems.forEach((it) => {
        const isThisHotel =
          String(it.place || "").includes(curName) || String(it.mapPlace || "").trim() === curName;
        if (!isThisHotel) {
          cleanedMid.push(it);
          return;
        }
        const memoText = String(it.memo || "");
        const hour = Number((String(it.time || "").match(/^(\d{1,2}):/) || [])[1]);
        const isAfternoonReCheckIn = Number.isFinite(hour) && hour >= 13 && hour <= 18 && /체크인/.test(memoText);
        if (isAfternoonReCheckIn) {
          return;
        }
        if (/체크아웃|코인로커|짐\s*이동/.test(memoText) && Number.isFinite(hour) && hour < 13) {
          it.memo = `연박 숙소 출발 (체크아웃·짐 이동 불필요 · ${curName})`;
        }
        if (Number.isFinite(hour) && hour >= 19) {
          sawEveningReturn = true;
        }
        cleanedMid.push(it);
      });
      if (cleanedMid.length !== midItems.length || sawEveningReturn) {
        state.schedulesByDay[midDayKey] = cleanedMid;
      }
    }

    return updatedCount;
  }

  function syncAllConfirmedHotelsToSchedules() {
    const totalNights = Math.max(0, getTotalDays() - 1);
    if (totalNights < 1) return 0;
    let totalUpdated = 0;
    const allHotel = state.hotels?.confirmedByKey?.all;
    if (allHotel && allHotel.name) {
      return syncConfirmedHotelToSchedules("all", allHotel.name, getLocationForNightKey("all"));
    }
    for (let n = 1; n <= totalNights; n += 1) {
      const k = String(n);
      const conf = state.hotels?.confirmedByKey?.[k];
      if (conf && conf.name) {
        totalUpdated += syncConfirmedHotelToSchedules(k, conf.name, getLocationForNightKey(k));
      }
    }
    return totalUpdated;
  }

  function distributeStayTotalAcrossNights(totalPrice, count) {
    if (totalPrice === null || totalPrice === undefined || Number.isNaN(Number(totalPrice)) || count <= 0) {
      return Array(Math.max(1, count)).fill(null);
    }
    const cleanTotal = Math.round(Number(totalPrice));
    if (count === 1) return [cleanTotal];
    const base = Math.floor(cleanTotal / count);
    const remainder = cleanTotal - base * count;
    const shares = [];
    for (let i = 0; i < count; i += 1) {
      shares.push(i < remainder ? base + 1 : base);
    }
    return shares;
  }

  function applyHotelConfirmation(slots, effectiveTarget, payload) {
    const {
      name,
      totalPrice,
      parkingLabel = "주차 확인 필요",
      roomBasis = "",
      rating = null,
      reviews = 0,
      link = "",
      rooms = 1,
    } = payload;

    const targetKeys = Array.isArray(effectiveTarget?.keys) && effectiveTarget.keys.length > 0
      ? effectiveTarget.keys
      : ["1"];
    const nightsCount = targetKeys.length;
    const shares = distributeStayTotalAcrossNights(totalPrice, nightsCount);

    targetKeys.forEach((k, idx) => {
      const slotForKey = slots.find((s) => s.key === k) || effectiveTarget;
      const nightPrice = shares[idx];
      const nightRooms = Math.max(1, Math.min(4, Number(rooms || getRoomsForNightKey(k)) || 1));
      state.hotels.confirmedByKey[k] = {
        name,
        price: nightPrice,
        stayTotalPrice: totalPrice !== null && totalPrice !== undefined ? Math.round(Number(totalPrice)) : null,
        stayNightsCount: nightsCount,
        stayGroupLabel: nightsCount >= 2 ? effectiveTarget.label : "",
        stayGroupKeys: nightsCount >= 2 ? [...targetKeys] : [],
        rooms: nightRooms,
        roomBasis: String(roomBasis || (nightRooms >= 2 ? `${nightRooms}객실 합계` : "")).trim(),
        parkingLabel,
        rating,
        reviews,
        link,
        checkInDate: slotForKey.checkInDate,
        checkOutDate: slotForKey.checkOutDate,
        groupCheckInDate: effectiveTarget.checkInDate,
        groupCheckOutDate: effectiveTarget.checkOutDate,
      };

      if (nightPrice !== null) {
        syncHotelExpense(k, slotForKey.label || `${k}박 차`, name, nightPrice, nightsCount);
      }
    });

    const syncedScheduleCount = syncConfirmedHotelToSchedules(
      targetKeys,
      name,
      effectiveTarget.area || getLocationForNightKey(targetKeys[0])
    );

    isEditingHotel = false;
    setHotelResultsCollapsed(effectiveTarget.cacheKey || targetKeys[0], true);
    showHint(el.hotelConfirmHint, "");
    saveState();
    renderHotels();
    renderAiItineraryPanel();
    renderSchedules();
    renderExpenses();
    return syncedScheduleCount;
  }

  function selectRecommendedHotel(slot, rec, effectiveTarget = null) {
    const slots = getHotelNightSlots();
    const target = effectiveTarget || getEffectiveHotelTarget(slots, slot);
    const priceVal =
      rec.totalPrice !== null && rec.totalPrice !== undefined && !Number.isNaN(Number(rec.totalPrice))
        ? Math.round(Number(rec.totalPrice))
        : null;

    const hotelName = rec.name || "";
    const activeRooms = Math.max(1, Math.min(4, Number(rec.rooms || getRoomsForNightKey(slot.key)) || 1));
    const syncedScheduleCount = applyHotelConfirmation(slots, target, {
      name: hotelName,
      totalPrice: priceVal,
      parkingLabel: rec.parkingLabel || "주차 확인 필요",
      roomBasis: String(rec.roomBasis || "").trim(),
      rating: rec.rating,
      reviews: rec.reviews || 0,
      link: rec.link || "",
      rooms: activeRooms,
    });

    el.confirmedHotelBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if (target?.isConsecutiveGroup) {
      showToast(
        `${target.label}에 "${hotelName}"이(가) 일괄 확정·균등 배분되었습니다.${syncedScheduleCount > 0 ? ` (일정 ${syncedScheduleCount}곳 반영)` : ""}`
      );
    } else if (syncedScheduleCount > 0) {
      showToast(`확정 숙소("${hotelName}")가 일정표 ${syncedScheduleCount}곳에 자동 반영되었습니다.`);
    }
  }

  function renderHotelRecommendationsForSlot(slot, effectiveTarget = null) {
    const cacheKey = effectiveTarget?.cacheKey || slot.key;
    const data =
      state.hotels?.recommendationsByKey?.[cacheKey] ||
      state.hotels?.recommendationsByKey?.[slot.key];
    const titleScope = effectiveTarget?.label || slot.label;

    if (!data || !Array.isArray(data.recommendations) || data.recommendations.length === 0) {
      el.hotelResultsWrap.hidden = false;
      el.hotelResultsWrap.classList.remove("is-collapsed");
      el.hotelResultsTitle.textContent = `${titleScope} AI 체급별 가성비 숙소 추천 TOP 5`;
      el.hotelResultsSummary.textContent = "아직 AI 맞춤 숙소 추천을 조회하지 않았습니다.";
      el.hotelResultsMeta.hidden = true;
      el.hotelResultsMeta.textContent = "";
      if (el.hotelUsedModelBadge) {
        el.hotelUsedModelBadge.hidden = true;
        el.hotelUsedModelBadge.textContent = "";
      }
      el.hotelResultsToggleBtn.hidden = true;
      el.hotelRecommendList.hidden = true;
      el.hotelRecommendList.innerHTML = "";
      if (el.hotelRecommendEmpty) {
        el.hotelRecommendEmpty.textContent = `위 '✨ ${titleScope} AI 맞춤 숙소 추천받기' 버튼을 누르면 컨셉·주차 조건·동선에 맞는 가성비 숙소 TOP 5가 이곳에 표시됩니다.`;
        el.hotelRecommendEmpty.hidden = false;
      }
      return;
    }

    const adults = Math.max(1, Math.min(8, Number(data.adults || getCurrentAdults()) || 1));
    const rooms = Math.max(1, Math.min(4, Number(data.rooms || getRoomsForNightKey(slot.key)) || 1));
    const nightsCount = Math.max(1, Number(data.nightsCount || effectiveTarget?.nightsCount || 1) || 1);
    const list = data.recommendations;
    el.hotelResultsTitle.textContent = `${titleScope} AI 체급별 가성비 숙소 추천 TOP ${list.length}`;
    el.hotelResultsSummary.textContent = data.summary || "컨셉·체급 내 가성비·주차·동선을 종합 분석한 결과입니다.";
    el.hotelResultsMeta.textContent = `성인 ${adults}명 · ${rooms}객실${nightsCount >= 2 ? ` · ${nightsCount}연박` : ""} · ${data.totalFound || list.length}개 중 TOP ${list.length}`;
    el.hotelResultsMeta.hidden = false;
    el.hotelResultsToggleBtn.hidden = false;
    if (el.hotelRecommendEmpty) {
      el.hotelRecommendEmpty.hidden = true;
    }
    if (el.hotelUsedModelBadge) {
      const modelLabel = formatUsedModelLabel(data);
      if (modelLabel) {
        el.hotelUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
        el.hotelUsedModelBadge.hidden = false;
      } else {
        el.hotelUsedModelBadge.textContent = "";
        el.hotelUsedModelBadge.hidden = true;
      }
    }
    el.hotelRecommendList.innerHTML = "";

    list.forEach((rec) => {
      const li = document.createElement("li");
      li.className = "ai-flight-card" + (rec.rank === 1 ? " is-top-rank" : "");

      const topDiv = document.createElement("div");
      topDiv.className = "ai-flight-top";

      const badgesDiv = document.createElement("div");
      badgesDiv.className = "ai-flight-badges";

      const rankBadge = document.createElement("span");
      rankBadge.className = "rank-badge" + (rec.rank === 1 ? " is-rank-1" : "");
      rankBadge.textContent = `${rec.rank}위`;

      const scoreBadge = document.createElement("span");
      scoreBadge.className = "score-badge";
      scoreBadge.textContent = `가성비 ${rec.score}점`;

      const parkingBadge = document.createElement("span");
      parkingBadge.className = "parking-badge";
      applyParkingBadgeStyle(parkingBadge, rec.parkingLabel);

      const nameStrong = document.createElement("strong");
      nameStrong.className = "ai-flight-airline";
      nameStrong.textContent = rec.name;

      badgesDiv.appendChild(rankBadge);
      badgesDiv.appendChild(scoreBadge);
      if (rec.roomBasis) {
        const basisBadge = document.createElement("span");
        basisBadge.className = "hotel-room-basis-badge";
        basisBadge.textContent = rec.roomBasis;
        badgesDiv.appendChild(basisBadge);
      }
      if (rec.distanceFromBase) {
        const distBadge = document.createElement("span");
        distBadge.className = "hotel-distance-badge";
        distBadge.textContent = `📍 ${rec.distanceFromBase}`;
        badgesDiv.appendChild(distBadge);
      }
      badgesDiv.appendChild(parkingBadge);
      if (rec.parkingNote && rec.parkingNote !== rec.parkingLabel) {
        const pNoteBadge = document.createElement("span");
        pNoteBadge.className = "hotel-parking-note-badge";
        pNoteBadge.textContent = rec.parkingNote;
        badgesDiv.appendChild(pNoteBadge);
      }
      badgesDiv.appendChild(nameStrong);

      if (rec.rating) {
        const ratingBadge = document.createElement("span");
        ratingBadge.className = "hotel-rating-badge";
        ratingBadge.textContent = rec.reviews
          ? `★ ${rec.rating} (${Number(rec.reviews).toLocaleString("ko-KR")})`
          : `★ ${rec.rating}`;
        badgesDiv.appendChild(ratingBadge);
      }

      const priceWrap = document.createElement("div");
      priceWrap.className = "ai-flight-price-wrap";

      const priceStrong = document.createElement("strong");
      priceStrong.className = "ai-flight-price";
      const recRooms = Math.max(1, Math.min(4, Number(rec.rooms || rooms) || 1));
      const basisLabel = rec.roomBasis || (recRooms >= 2 ? `${recRooms}객실 합계` : "");
      if (rec.totalPrice) {
        if (nightsCount >= 2) {
          priceStrong.textContent = `${nightsCount}연박 총 ${formatCurrency(rec.totalPrice)} (${recRooms}객실)`;
          priceWrap.appendChild(priceStrong);
          const avgNight = rec.avgPerNightPrice || Math.round(rec.totalPrice / nightsCount);
          const perPerson = rec.perPersonPrice || Math.round(rec.totalPrice / adults);
          const sub = document.createElement("span");
          sub.className = "ai-flight-price-sub";
          const subParts = [`1박 평균 ${formatCurrency(avgNight)}`];
          if (basisLabel) subParts.push(basisLabel);
          if (adults >= 2) subParts.push(`1인 약 ${formatCurrency(perPerson)}`);
          sub.textContent = subParts.join(" · ");
          priceWrap.appendChild(sub);
        } else if (adults >= 2 || recRooms >= 2) {
          priceStrong.textContent = recRooms >= 2
            ? `${adults}명 · ${recRooms}실 총 ${formatCurrency(rec.totalPrice)}`
            : `${adults}명 총 ${formatCurrency(rec.totalPrice)}`;
          priceWrap.appendChild(priceStrong);
          const sub = document.createElement("span");
          sub.className = "ai-flight-price-sub";
          const perPerson = rec.perPersonPrice || Math.round(rec.totalPrice / adults);
          const subParts = [];
          if (basisLabel) subParts.push(basisLabel);
          if (adults >= 2) subParts.push(`1인 약 ${formatCurrency(perPerson)}`);
          if (subParts.length > 0) {
            sub.textContent = subParts.join(" · ");
            priceWrap.appendChild(sub);
          }
        } else {
          priceStrong.textContent = formatCurrency(rec.totalPrice);
          priceWrap.appendChild(priceStrong);
        }
      } else {
        priceStrong.textContent = "요금 미정";
        priceWrap.appendChild(priceStrong);
      }

      topDiv.appendChild(badgesDiv);
      topDiv.appendChild(priceWrap);

      const bottomDiv = document.createElement("div");
      bottomDiv.className = "ai-flight-bottom";

      const reasonP = document.createElement("p");
      reasonP.className = "ai-flight-reason";
      reasonP.textContent = rec.reason || "요청하신 컨셉과 동선에 잘 맞는 숙소입니다.";

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "ai-flight-actions";

      if (currentMode === "domestic") {
        const loc = getLocationForNightKey(slot.key).trim();
        const q = encodeURIComponent(loc ? `${loc} ${rec.name}` : rec.name);

        const naverBtn = document.createElement("a");
        naverBtn.className = "btn-google-flight-link";
        naverBtn.href = `https://map.naver.com/p/search/${q}`;
        naverBtn.target = "_blank";
        naverBtn.rel = "noopener noreferrer";
        naverBtn.textContent = "네이버 지도 ↗";
        actionsDiv.appendChild(naverBtn);

        const kakaoBtn = document.createElement("a");
        kakaoBtn.className = "btn-google-flight-link";
        kakaoBtn.href = `https://map.kakao.com/link/search/${q}`;
        kakaoBtn.target = "_blank";
        kakaoBtn.rel = "noopener noreferrer";
        kakaoBtn.textContent = "카카오맵 ↗";
        actionsDiv.appendChild(kakaoBtn);
      } else if (rec.link && /^https?:\/\//i.test(rec.link)) {
        const linkBtn = document.createElement("a");
        linkBtn.className = "btn-google-flight-link";
        linkBtn.href = rec.link;
        linkBtn.target = "_blank";
        linkBtn.rel = "noopener noreferrer";
        linkBtn.textContent = "숙소 상세 보기 ↗";
        actionsDiv.appendChild(linkBtn);
      }

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "btn-select-ai-flight";
      selectBtn.textContent = nightsCount >= 2 ? `이 숙소로 ${nightsCount}연박 확정` : "이 숙소 선택";
      selectBtn.addEventListener("click", () => selectRecommendedHotel(slot, rec, effectiveTarget));
      actionsDiv.appendChild(selectBtn);

      bottomDiv.appendChild(reasonP);
      bottomDiv.appendChild(actionsDiv);

      li.appendChild(topDiv);
      li.appendChild(bottomDiv);
      el.hotelRecommendList.appendChild(li);
    });

    const resolvedCollapsed =
      hotelCollapsedByKey[cacheKey] !== undefined
        ? Boolean(hotelCollapsedByKey[cacheKey])
        : false;
    setHotelResultsCollapsed(cacheKey, resolvedCollapsed);
    el.hotelResultsWrap.hidden = false;
  }

  function getFlightCollapsedSummaryText() {
    const { flight } = state;
    const adults = getCurrentAdults();
    if (!flight.confirmed) {
      return "항공권 미확정 · 펼치기 ▼를 눌러 조회하세요";
    }
    const dep = extractAirportCode(flight.departure) || "출발";
    const arr = extractAirportCode(flight.arrival) || "도착";
    const airline = flight.airline.trim() || "항공권 확정";
    const priceText =
      flight.price !== null && flight.price !== undefined
        ? adults >= 2
          ? ` (${adults}명 총 ${formatCurrency(flight.price)})`
          : ` (${formatCurrency(flight.price)})`
        : "";
    return `${dep} → ${arr} · ${airline}${priceText}`;
  }

  function getDomTransportCollapsedSummaryText() {
    const dom = state.domesticTransport || defaultDomesticTransportState();
    const adults = getCurrentAdults();
    if (!dom.confirmed) {
      return "이동수단 미확정 · 펼치기 ▼를 눌러 조회하세요";
    }
    const tabMap = { car: "🚗 자차/렌터카", train: "🚄 기차", bus: "🚌 버스", domestic_flight: "✈️ 국내선" };
    const prefix = tabMap[dom.confirmedTab] || "🚗 이동수단";
    const title = dom.title.trim() || "확정";
    const priceText =
      dom.price !== null && dom.price !== undefined
        ? adults >= 2
          ? ` (${adults}명 총 ${formatCurrency(dom.price)})`
          : ` (${formatCurrency(dom.price)})`
        : "";
    return `${prefix} · ${title}${priceText}`;
  }

  function getHotelCollapsedSummaryText() {
    const slots = getHotelNightSlots();
    if (slots.length === 0) {
      return "상단 날짜를 선택하면 박수별 숙소 확인이 활성화됩니다";
    }
    if (state.hotels.wholeStayMode) {
      const allConf = state.hotels.confirmedByKey?.all;
      if (allConf && allConf.name) {
        const priceStr = allConf.price !== null && allConf.price !== undefined ? ` · 총 ${formatCurrency(allConf.price)}` : "";
        return `전체 기간 확정 완료 · ${allConf.name}${priceStr}`;
      }
      return `전체 기간 미확정 · 펼치기 ▼를 눌러 숙소를 선택하세요`;
    }
    let confirmedCount = 0;
    let totalPrice = 0;
    slots.forEach((slot) => {
      const conf = state.hotels.confirmedByKey?.[slot.key];
      if (conf && conf.name) {
        confirmedCount += 1;
        totalPrice += Number(conf.price) || 0;
      }
    });
    if (confirmedCount === 0) {
      return `총 ${slots.length}박 · 아직 확정된 숙소가 없습니다`;
    }
    const pricePart = totalPrice > 0 ? ` · 총 ${formatCurrency(totalPrice)}` : "";
    return `${slots.length}박 중 ${confirmedCount}박 확정 완료${pricePart}`;
  }

  function updateSectionCollapseUI(sectionKey) {
    if (sectionKey === "flight") {
      const collapsed = Boolean(state.flightCollapsed);
      el.flightCardBody.hidden = collapsed;
      el.flightDateSummary.hidden = collapsed;
      el.flightCollapsedSummary.hidden = !collapsed;
      if (collapsed) {
        el.flightCollapsedSummary.textContent = getFlightCollapsedSummaryText();
      }
      el.flightCollapseBtn.textContent = collapsed ? "펼치기 ▼" : "접기 ▲";
      el.flightCollapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    } else if (sectionKey === "domTransport") {
      const collapsed = Boolean(state.domTransportCollapsed);
      el.domTransportCardBody.hidden = collapsed;
      el.domTransportDateSummary.hidden = collapsed;
      el.domTransportCollapsedSummary.hidden = !collapsed;
      if (collapsed) {
        el.domTransportCollapsedSummary.textContent = getDomTransportCollapsedSummaryText();
      }
      el.domTransportCollapseBtn.textContent = collapsed ? "펼치기 ▼" : "접기 ▲";
      el.domTransportCollapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    } else if (sectionKey === "hotel") {
      const collapsed = Boolean(state.hotelCollapsed);
      el.hotelCardBody.hidden = collapsed;
      el.hotelDateSummary.hidden = collapsed;
      el.hotelCollapsedSummary.hidden = !collapsed;
      if (collapsed) {
        el.hotelCollapsedSummary.textContent = getHotelCollapsedSummaryText();
      }
      el.hotelCollapseBtn.textContent = collapsed ? "펼치기 ▼" : "접기 ▲";
      el.hotelCollapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    } else if (sectionKey === "checklist") {
      const collapsed = Boolean(state.checklistCollapsed);
      el.checklistCardBody.hidden = collapsed;
      el.checklistCollapseBtn.textContent = collapsed ? "펼치기 ▼" : "접기 ▲";
      el.checklistCollapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
  }

  function expandSectionIfCollapsed(sectionKey) {
    const propMap = {
      flight: "flightCollapsed",
      domTransport: "domTransportCollapsed",
      hotel: "hotelCollapsed",
      checklist: "checklistCollapsed",
    };
    const prop = propMap[sectionKey];
    if (!prop || !state[prop]) return;
    state[prop] = false;
    saveState();
    updateSectionCollapseUI(sectionKey);
  }

  function renderHotels() {
    const adults = getCurrentAdults();
    const defaultRooms = getDefaultRooms();
    el.hotelWholeStayToggle.checked = Boolean(state.hotels.wholeStayMode);
    el.hotelParkingPref.value = state.hotels.parkingPref || "any";
    if (el.hotelDefaultRooms) {
      el.hotelDefaultRooms.value = String(defaultRooms);
    }
    if (el.hotelDefaultRoomsHint) {
      el.hotelDefaultRoomsHint.textContent = state.hotels.defaultRoomsManual
        ? "(직접 설정)"
        : "(성인 2명당 1실 자동)";
    }

    const slots = getHotelNightSlots();
    if (el.hotelStatusBadge) {
      if (slots.length === 0) {
        el.hotelStatusBadge.textContent = "미확정";
        el.hotelStatusBadge.classList.remove("is-confirmed");
      } else {
        const confCount = slots.filter((s) => Boolean(state.hotels.confirmedByKey?.[s.key]?.name)).length;
        if (confCount === slots.length) {
          el.hotelStatusBadge.textContent = "확정 완료";
          el.hotelStatusBadge.classList.add("is-confirmed");
        } else if (confCount > 0) {
          el.hotelStatusBadge.textContent = `${confCount}/${slots.length}박 확정`;
          el.hotelStatusBadge.classList.add("is-confirmed");
        } else {
          el.hotelStatusBadge.textContent = "미확정";
          el.hotelStatusBadge.classList.remove("is-confirmed");
        }
      }
    }

    if (slots.length === 0) {
      el.hotelAdultsBadge.textContent = formatHotelOccupancyBadge(adults, defaultRooms);
      el.hotelDateSummary.textContent = "상단에서 1박 이상의 출발일·도착일을 선택하면 박수별 숙소 탭이 생성됩니다.";
      el.hotelEmptyNotice.hidden = false;
      el.hotelWorkspace.hidden = true;
      updateSectionCollapseUI("hotel");
      return;
    }

    el.hotelDateSummary.textContent = state.hotels.wholeStayMode
      ? `${state.startDate} ~ ${state.endDate} 전체 기간 통합 조회 모드`
      : `${state.startDate} ~ ${state.endDate} · 총 ${slots.length}박 일정`;
    el.hotelEmptyNotice.hidden = true;
    el.hotelWorkspace.hidden = false;

    let activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey);
    if (!activeSlot) {
      activeSlot = slots[0];
      state.hotels.activeNightKey = activeSlot.key;
    }

    const effectiveTarget = getEffectiveHotelTarget(slots, activeSlot);
    const activeRooms = getRoomsForNightKey(activeSlot.key);
    el.hotelAdultsBadge.textContent = formatHotelOccupancyBadge(adults, activeRooms, activeSlot.label);

    const stayGroups = state.hotels.wholeStayMode ? [] : computeConsecutiveStayGroups(slots);

    // 박수별 탭 렌더링 (지역명·객실 수·연박·확정 숙소명 함께 표시)
    el.hotelNightTabs.innerHTML = "";
    slots.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const confirmed = state.hotels.confirmedByKey[slot.key];
      const isConfirmed = Boolean(confirmed?.name);
      const slotArea = getLocationForNightKey(slot.key);
      const slotRooms = getRoomsForNightKey(slot.key);
      const slotGroup = stayGroups.find((g) => g.keys.includes(slot.key));
      const inActiveGroup = Boolean(
        !state.hotels.splitConsecutiveStay &&
          effectiveTarget?.isConsecutiveGroup &&
          effectiveTarget.keys.includes(slot.key)
      );
      btn.className =
        "day-tab" +
        (slot.key === activeSlot.key ? " is-active" : "") +
        (inActiveGroup && slot.key !== activeSlot.key ? " is-group-linked" : "");
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", slot.key === activeSlot.key ? "true" : "false");

      const labelSpan = document.createElement("span");
      labelSpan.className = "day-tab-label";
      const stayMark =
        !state.hotels.splitConsecutiveStay && slotGroup?.isConsecutiveGroup
          ? ` (${slotGroup.nightsCount}연박)`
          : "";
      labelSpan.textContent = `${slot.label}${stayMark}${isConfirmed ? " ✓" : ""}`;

      const dateSpan = document.createElement("span");
      dateSpan.className = "day-tab-date";
      dateSpan.textContent = slot.shortLabel;

      btn.appendChild(labelSpan);
      btn.appendChild(dateSpan);

      const baseSubText = isConfirmed ? confirmed.name : slotArea;
      const roomSuffix = `${slotRooms}실`;
      const subText = baseSubText ? `${baseSubText} · ${roomSuffix}` : roomSuffix;
      if (subText) {
        const areaSpan = document.createElement("span");
        areaSpan.className = "day-tab-area";
        areaSpan.textContent = subText;
        areaSpan.title = subText;
        btn.appendChild(areaSpan);
      }

      btn.addEventListener("click", () => {
        if (state.hotels.activeNightKey === slot.key) return;
        state.hotels.activeNightKey = slot.key;
        isEditingHotel = false;
        showHint(el.hotelErrorHint, "");
        showHint(el.hotelConfirmHint, "");
        saveState();
        renderHotels();
      });

      el.hotelNightTabs.appendChild(btn);
    });

    el.activeNightTitle.textContent = effectiveTarget.label;
    el.activeNightDates.textContent = effectiveTarget.dateRangeText;
    el.hotelCityLabel.textContent = `${activeSlot.label} 숙박 도시 / 지역`;
    el.applyHotelLocationAllBtn.hidden = Boolean(state.hotels.wholeStayMode) || slots.length <= 1;

    if (el.hotelStayGroupBanner) {
      if (effectiveTarget.inMultiNightGroup && !state.hotels.wholeStayMode && effectiveTarget.group) {
        const grp = effectiveTarget.group;
        el.hotelStayGroupBadge.textContent = `${grp.nights[0]}~${grp.nights[grp.nights.length - 1]}박 차 · ${grp.nightsCount}연박`;
        el.hotelStayGroupDesc.textContent = state.hotels.splitConsecutiveStay
          ? `연박 분리 모드: 현재 ${activeSlot.label} 1박 단위로만 따로 조회·확정합니다.`
          : `"${grp.area}" 연속 체류(${grp.checkInDate}~${grp.checkOutDate})로 묶어 추천·외부조회·일괄 확정합니다.`;
        if (el.hotelSplitStayToggle) {
          el.hotelSplitStayToggle.checked = Boolean(state.hotels.splitConsecutiveStay);
        }
        el.hotelStayGroupBanner.hidden = false;
      } else {
        el.hotelStayGroupBanner.hidden = true;
      }
    }

    if (el.hotelNightRoomsLabel) {
      el.hotelNightRoomsLabel.textContent = `${activeSlot.label} 객실 수`;
    }
    if (el.hotelNightRoomsSelect) {
      el.hotelNightRoomsSelect.value = String(activeRooms);
    }
    if (el.hotelNightOccupancyPill) {
      el.hotelNightOccupancyPill.textContent = formatHotelOccupancyBadge(adults, activeRooms);
    }

    const currentNightLocation = getLocationForNightKey(activeSlot.key);
    if (document.activeElement !== el.hotelCity) {
      el.hotelCity.value = currentNightLocation;
    }

    const aiReason = state.hotels.recommendedReasonsByKey?.[activeSlot.key] || "";
    if (aiReason) {
      el.aiNightAreaReason.textContent = `✨ AI 추천 숙박 지역 (${currentNightLocation}): ${aiReason}`;
      el.aiNightAreaReason.hidden = false;
    } else {
      el.aiNightAreaReason.textContent = "";
      el.aiNightAreaReason.hidden = true;
    }

    el.aiRecommendHotelsBtnText.textContent = `${effectiveTarget.label} AI 맞춤 숙소 추천받기`;
    el.hotelConfirmSubTitle.textContent = `${effectiveTarget.label} 확정 숙소`;
    if (el.hotelManualPriceLabel) {
      el.hotelManualPriceLabel.textContent = effectiveTarget.isConsecutiveGroup
        ? `총 숙박비 (원) · ${effectiveTarget.nightsCount}연박 전체 총액 (박별 균등 배분)`
        : "총 숙박비 (원)";
    }

    const savedConcept = state.hotels.conceptsByKey[activeSlot.key] || "";
    if (document.activeElement !== el.hotelConceptInput) {
      el.hotelConceptInput.value = savedConcept;
    }

    // 모드별 외부 숙소 버튼 & 빠른 컨셉 태그 전환
    const isDomestic = currentMode === "domestic";
    el.overseasHotelSearchBtns.hidden = isDomestic;
    el.domesticHotelSearchBtns.hidden = !isDomestic;
    el.hotelScreenshotPanelTitle.textContent = isDomestic
      ? "여기어때·야놀자·네이버 호텔 스크린샷으로 AI 비교하기"
      : "아고다·부킹닷컴·구글 호텔 스크린샷으로 AI 비교하기";

    const conceptPresets = isDomestic ? DOMESTIC_HOTEL_CONCEPTS : OVERSEAS_HOTEL_CONCEPTS;
    el.hotelConceptTagsContainer.innerHTML = "";
    conceptPresets.forEach((preset) => {
      const tagBtn = document.createElement("button");
      tagBtn.type = "button";
      tagBtn.className = "concept-tag" + (savedConcept === preset.value ? " is-selected" : "");
      tagBtn.setAttribute("data-hotel-concept", preset.value);
      tagBtn.textContent = preset.label;
      tagBtn.addEventListener("click", () => {
        const key = state.hotels.activeNightKey || "1";
        state.hotels.conceptsByKey[key] = preset.value;
        el.hotelConceptInput.value = preset.value;
        saveState();
        renderHotels();
      });
      el.hotelConceptTagsContainer.appendChild(tagBtn);
    });

    renderHotelRecommendationsForSlot(activeSlot, effectiveTarget);

    // 확정 숙소 박스 / 입력 폼
    const confirmed = state.hotels.confirmedByKey[activeSlot.key];
    const showConfirmed = Boolean(confirmed && confirmed.name) && !isEditingHotel;

    el.confirmedHotelBox.hidden = !showConfirmed;
    el.hotelConfirmForm.hidden = showConfirmed;
    el.cancelHotelEditBtn.hidden = !(confirmed && confirmed.name && isEditingHotel);

    if (showConfirmed) {
      const confRooms = Math.max(1, Math.min(4, Number(confirmed.rooms || activeRooms) || 1));
      const isGroupedConf = Boolean(confirmed.stayNightsCount >= 2);
      const badgeLabel = isGroupedConf
        ? (confirmed.stayGroupLabel || `${confirmed.stayNightsCount}연박`)
        : activeSlot.label;
      el.confirmedHotelNightBadge.textContent = `${badgeLabel} · ${confRooms}객실`;
      el.confirmedHotelNameText.textContent = confirmed.name;
      applyParkingBadgeStyle(el.confirmedHotelParkingBadge, confirmed.parkingLabel);
      el.confirmedHotelDatesText.textContent =
        isGroupedConf && confirmed.groupCheckInDate && confirmed.groupCheckOutDate
          ? `${activeSlot.dateRangeText} (연박 ${confirmed.groupCheckInDate}~${confirmed.groupCheckOutDate})`
          : activeSlot.dateRangeText;
      el.confirmedHotelRatingText.textContent = confirmed.rating
        ? `★ ${confirmed.rating}${confirmed.reviews ? ` (리뷰 ${Number(confirmed.reviews).toLocaleString("ko-KR")})` : ""}`
        : "";

      if (confirmed.price !== null && confirmed.price !== undefined) {
        if (isGroupedConf) {
          el.confirmedHotelPriceText.textContent = `${activeSlot.label} 배분 ${formatCurrency(confirmed.price)}`;
          const subBits = [];
          if (confirmed.stayTotalPrice !== null && confirmed.stayTotalPrice !== undefined) {
            subBits.push(`${confirmed.stayNightsCount}연박 총 ${formatCurrency(confirmed.stayTotalPrice)}`);
          }
          if (confirmed.roomBasis) subBits.push(confirmed.roomBasis);
          else if (confRooms >= 2) subBits.push(`${confRooms}객실`);
          if (adults >= 2) subBits.push(`1박·1인 약 ${formatCurrency(Math.round(confirmed.price / adults))}`);
          el.confirmedHotelPricePerPerson.textContent = subBits.join(" · ");
          el.confirmedHotelPricePerPerson.hidden = subBits.length === 0;
        } else if (adults >= 2 || confRooms >= 2) {
          el.confirmedHotelPriceText.textContent = confRooms >= 2
            ? `${adults}명 · ${confRooms}실 총 ${formatCurrency(confirmed.price)}`
            : `${adults}명 총 ${formatCurrency(confirmed.price)}`;
          const subBits = [];
          if (confirmed.roomBasis) subBits.push(confirmed.roomBasis);
          if (adults >= 2) subBits.push(`1인 약 ${formatCurrency(Math.round(confirmed.price / adults))}`);
          if (subBits.length > 0) {
            el.confirmedHotelPricePerPerson.textContent = subBits.join(" · ");
            el.confirmedHotelPricePerPerson.hidden = false;
          } else {
            el.confirmedHotelPricePerPerson.hidden = true;
          }
        } else {
          el.confirmedHotelPriceText.textContent = formatCurrency(confirmed.price);
          el.confirmedHotelPricePerPerson.hidden = true;
        }
      } else {
        el.confirmedHotelPriceText.textContent = "금액 미입력";
        el.confirmedHotelPricePerPerson.hidden = true;
      }

      if (confirmed.link && /^https?:\/\//i.test(confirmed.link)) {
        el.confirmedHotelLink.href = confirmed.link;
        el.confirmedHotelLink.hidden = false;
      } else {
        el.confirmedHotelLink.removeAttribute("href");
        el.confirmedHotelLink.hidden = true;
      }
    } else {
      if (document.activeElement !== el.hotelManualName) {
        el.hotelManualName.value = confirmed?.name || "";
      }
      if (document.activeElement !== el.hotelManualPrice) {
        const defaultFormPrice =
          effectiveTarget.isConsecutiveGroup && confirmed?.stayTotalPrice !== null && confirmed?.stayTotalPrice !== undefined
            ? confirmed.stayTotalPrice
            : confirmed?.price;
        el.hotelManualPrice.value =
          defaultFormPrice !== null && defaultFormPrice !== undefined ? String(defaultFormPrice) : "";
      }
      el.hotelManualParking.value = confirmed?.parkingLabel || "주차 확인 필요";
    }
    updateSectionCollapseUI("hotel");
  }

  function formatDateTimeShort(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${day} ${hh}:${mm}`;
  }

  function renderDomesticTransport() {
    const dom = state.domesticTransport || defaultDomesticTransportState();
    const adults = getCurrentAdults();
    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);

    if (start && end) {
      el.domTransportDateSummary.textContent = `${state.startDate} ~ ${state.endDate} · 성인 ${adults}명 기준`;
    } else {
      el.domTransportDateSummary.textContent = `상단에서 출발일과 도착일을 선택하면 자동 연동됩니다. (현재 성인 ${adults}명)`;
    }

    const activeTab = dom.tab || "car";
    el.domTransportTabs.forEach((btn) => {
      const isSelected = btn.getAttribute("data-dom-tab") === activeTab;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    });

    el.domPanelCar.hidden = activeTab !== "car";
    el.domPanelTrain.hidden = activeTab !== "train";
    el.domPanelBus.hidden = activeTab !== "bus";
    el.domPanelFlight.hidden = activeTab !== "domestic_flight";

    const carSubMode = dom.carSubMode === "rental" ? "rental" : "own";
    el.domCarSubBtns.forEach((btn) => {
      const selected = btn.getAttribute("data-dom-car-mode") === carSubMode;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    renderRentalCarPanel();

    if (document.activeElement !== el.domCarOrigin) el.domCarOrigin.value = dom.carOrigin || "";
    if (document.activeElement !== el.domCarDest) el.domCarDest.value = dom.carDest || "";
    if (document.activeElement !== el.domTrainOrigin) el.domTrainOrigin.value = dom.trainOrigin || "";
    if (document.activeElement !== el.domTrainDest) el.domTrainDest.value = dom.trainDest || "";
    if (document.activeElement !== el.domBusOrigin) el.domBusOrigin.value = dom.busOrigin || "";
    if (document.activeElement !== el.domBusDest) el.domBusDest.value = dom.busDest || "";
    if (document.activeElement !== el.domFlightOrigin) el.domFlightOrigin.value = dom.flightOrigin || "GMP - 서울 김포";
    if (document.activeElement !== el.domFlightDest) el.domFlightDest.value = dom.flightDest || "CJU - 제주";

    // 확정 입력 폼 라벨을 탭에 맞게 조정
    const isCar = activeTab === "car";
    el.domConfirmTitleLabel.textContent = isCar
      ? "이동 수단 / 차종"
      : activeTab === "train"
        ? "열차 / 편명"
        : activeTab === "bus"
          ? "버스 / 노선명"
          : "항공사명";
    el.domConfirmTitle.placeholder = isCar
      ? "예: 자차, 렌터카(쏘카)"
      : activeTab === "train"
        ? "예: KTX-이음, SRT"
        : activeTab === "bus"
          ? "예: 우등 고속버스"
          : "예: 대한항공, 진에어";
    el.domConfirmOutboundLabel.textContent = isCar ? "예상 소요시간" : "가는 편 시간";
    el.domConfirmOutbound.placeholder = isCar ? "예: 약 2시간 30분" : "예: 09:30 → 11:20";
    el.domConfirmInboundLabel.textContent = isCar ? "메모 (선택)" : "오는 편 시간";
    el.domConfirmInbound.placeholder = isCar ? "예: 휴게소 1회 경유" : "예: 18:10 → 20:00";
    el.domConfirmPriceLabel.textContent = isCar ? "주유·통행료/렌트 총액 (원)" : "왕복 총액 (원)";

    const showConfirmed = Boolean(dom.confirmed) && !isEditingDomTransport;
    el.domTransportStatusPill.textContent = dom.confirmed ? "확정 완료" : "미확정";
    el.domTransportStatusPill.classList.toggle("is-confirmed", Boolean(dom.confirmed));
    el.confirmedDomTransportBox.hidden = !showConfirmed;
    el.domTransportConfirmForm.hidden = showConfirmed;
    el.cancelDomEditBtn.hidden = !(dom.confirmed && isEditingDomTransport);

    const tabLabelMap = {
      car: "🚗 자차 / 렌터카",
      train: "🚄 KTX / SRT",
      bus: "🚌 고속 / 시외버스",
      domestic_flight: "✈️ 국내선 항공",
    };

    if (showConfirmed) {
      el.confirmedDomTypeBadge.textContent = tabLabelMap[dom.confirmedTab] || "국내 이동수단";
      el.confirmedDomTitleText.textContent = dom.title || "이동수단";
      el.confirmedDomDetail1.textContent = dom.outbound
        ? (dom.confirmedTab === "car" ? `소요시간 ${dom.outbound}` : `가는 편 ${dom.outbound}`)
        : "";
      el.confirmedDomDetail2.textContent = dom.inbound
        ? (dom.confirmedTab === "car" ? dom.inbound : `오는 편 ${dom.inbound}`)
        : "";

      if (dom.price !== null && dom.price !== undefined) {
        if (adults >= 2) {
          el.confirmedDomPriceText.textContent = `${adults}명 총 ${formatCurrency(dom.price)}`;
          el.confirmedDomPricePerPerson.textContent = `1인 약 ${formatCurrency(Math.round(dom.price / adults))}`;
          el.confirmedDomPricePerPerson.hidden = false;
        } else {
          el.confirmedDomPriceText.textContent = formatCurrency(dom.price);
          el.confirmedDomPricePerPerson.hidden = true;
        }
      } else {
        el.confirmedDomPriceText.textContent = "금액 미입력";
        el.confirmedDomPricePerPerson.hidden = true;
      }
    } else {
      if (document.activeElement !== el.domConfirmTitle) el.domConfirmTitle.value = dom.title || "";
      if (document.activeElement !== el.domConfirmOutbound) el.domConfirmOutbound.value = dom.outbound || "";
      if (document.activeElement !== el.domConfirmInbound) el.domConfirmInbound.value = dom.inbound || "";
      if (document.activeElement !== el.domConfirmPrice) {
        el.domConfirmPrice.value = dom.price !== null && dom.price !== undefined ? String(dom.price) : "";
      }
    }
    updateSectionCollapseUI("domTransport");

    if (dom.aiResult && Array.isArray(dom.aiResult.recommendations) && dom.aiResult.recommendations.length > 0) {
      renderDomAiRecommendations(dom.aiResult, { preserveCollapsed: true });
    } else {
      el.domAiResultsWrap.hidden = true;
      el.domAiRecommendList.innerHTML = "";
    }
  }

  function renderModeAndArchiveHeader() {
    el.archiveCountBadge.textContent = String(archiveTrips.length);

    const isOverseas = currentMode === "overseas";
    el.modeOverseasBtn.classList.toggle("is-active", isOverseas);
    el.modeOverseasBtn.setAttribute("aria-selected", isOverseas ? "true" : "false");
    el.modeDomesticBtn.classList.toggle("is-active", !isOverseas);
    el.modeDomesticBtn.setAttribute("aria-selected", !isOverseas ? "true" : "false");

    el.flightCard.hidden = !isOverseas;
    el.domesticTransportCard.hidden = isOverseas;

    // 모드에 따른 자연스러운 placeholder 전환
    el.tripTitle.placeholder = isOverseas
      ? "예: 도쿄·삿포로 3박 4일 힐링 여행"
      : "예: 강릉·속초 2박 3일 힐링 여행";
    el.hotelCity.placeholder = isOverseas
      ? "예: 삿포로역·스스키노, 조잔케이 온천, 오타루"
      : "예: 강릉 경포·안목, 속초 중앙시장, 제주 애월";
    el.aiItineraryCity.placeholder = isOverseas
      ? "예: 삿포로, 오사카, 파리"
      : "예: 강릉, 경주, 부산, 여수, 제주";
    el.schedulePlace.placeholder = isOverseas
      ? "예: 오도리 공원, 성산일출봉"
      : "예: 안목해변 카페거리, 경포대";

    if (state.currentSavedTripId && state.currentSavedTripName) {
      el.editingTripName.textContent = state.currentSavedTripName;
      el.editingTripBanner.hidden = false;
    } else {
      el.editingTripName.textContent = "";
      el.editingTripBanner.hidden = true;
    }
  }

  function getVisualImageSrc(visual) {
    if (!visual) return "";
    if (typeof visual.imageDataUrl === "string" && visual.imageDataUrl.startsWith("data:")) {
      return visual.imageDataUrl;
    }
    return typeof visual.imageUrl === "string" ? visual.imageUrl : "";
  }

  function renderVisualPanel() {
    const visual = state.visual || defaultVisualState();
    const selectedStyle = visual.style || "map";
    const selectedRatio = visual.aspectRatio || "3:4";

    el.visualStyleBtns.forEach((btn) => {
      const isSelected = btn.getAttribute("data-visual-style") === selectedStyle;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-checked", isSelected ? "true" : "false");
    });

    el.visualRatioBtns.forEach((btn) => {
      const isSelected = btn.getAttribute("data-visual-ratio") === selectedRatio;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-checked", isSelected ? "true" : "false");
    });

    const imgSrc = getVisualImageSrc(visual);
    if (imgSrc) {
      el.visualPreviewImg.onerror = () => {
        if (visual.imageUrl && el.visualPreviewImg.src !== visual.imageUrl) {
          el.visualPreviewImg.src = visual.imageUrl;
        }
      };
      el.visualPreviewImg.src = imgSrc;
      el.visualDownloadLink.href = imgSrc;
      const safeFileName = (state.title || state.aiItinerary.city || "travel-itinerary")
        .replace(/[\\/:*?"<>|]/g, "")
        .trim() || "travel-itinerary";
      el.visualDownloadLink.setAttribute("download", `${safeFileName}.png`);
      el.visualPreviewBox.hidden = false;
    } else {
      el.visualPreviewImg.onerror = null;
      el.visualPreviewImg.removeAttribute("src");
      el.visualDownloadLink.href = "#";
      el.visualPreviewBox.hidden = true;
    }
  }

  function renderAll() {
    renderRoomLabel();
    renderModeAndArchiveHeader();
    renderTripInfo();
    renderFlight();
    renderDomesticTransport();
    renderRentalCarPanel();
    renderHotels();
    renderAiItineraryPanel();
    renderWeatherBriefing();
    renderVisualPanel();
    renderDayTabs();
    renderSchedules();
    renderChecklist();
    renderExpenses();
  }

  // 이벤트 핸들러: 여행 기본 정보
  el.tripTitle.addEventListener("input", (e) => {
    state.title = e.target.value;
    saveState();
    renderTripInfo();
  });

  function renderKoreanCalendar() {
    el.calMonthTitle.textContent = `${calViewYear}년 ${calViewMonth + 1}월`;
    el.calStepHint.textContent =
      calActiveField === "start" ? "출발일을 선택해 주세요" : "도착일을 선택해 주세요";

    el.startDateTrigger.classList.toggle(
      "is-active-step",
      !el.koreanCalendarPopover.hidden && calActiveField === "start"
    );
    el.endDateTrigger.classList.toggle(
      "is-active-step",
      !el.koreanCalendarPopover.hidden && calActiveField === "end"
    );

    const firstDayOfMonth = new Date(calViewYear, calViewMonth, 1);
    const startOffset = firstDayOfMonth.getDay(); // 0 (일) ~ 6 (토)
    const gridStartDate = new Date(calViewYear, calViewMonth, 1 - startOffset);
    const todayIso = toIsoDate(new Date());

    el.calDaysGrid.innerHTML = "";

    for (let i = 0; i < 42; i += 1) {
      const cellDate = new Date(
        gridStartDate.getFullYear(),
        gridStartDate.getMonth(),
        gridStartDate.getDate() + i
      );
      const iso = toIsoDate(cellDate);
      const isOutside = cellDate.getMonth() !== calViewMonth;
      const dayOfWeek = cellDate.getDay();
      const holidayName = getHolidayName(iso);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kr-cal-day";
      btn.dataset.date = iso;

      if (isOutside) btn.classList.add("is-outside");
      if (dayOfWeek === 0) btn.classList.add("is-sun");
      if (dayOfWeek === 6) btn.classList.add("is-sat");
      if (holidayName) btn.classList.add("is-holiday");
      if (iso === todayIso) btn.classList.add("is-today");

      const isStart = Boolean(state.startDate && iso === state.startDate);
      const isEnd = Boolean(state.endDate && iso === state.endDate);
      const isInRange = Boolean(
        state.startDate && state.endDate && iso > state.startDate && iso < state.endDate
      );

      if (isInRange) btn.classList.add("is-in-range");
      if (isStart) btn.classList.add("is-range-start");
      if (isEnd) btn.classList.add("is-range-end");

      const numSpan = document.createElement("span");
      numSpan.className = "kr-cal-day-num";
      numSpan.textContent = String(cellDate.getDate());
      btn.appendChild(numSpan);

      if (holidayName) {
        const holSpan = document.createElement("span");
        holSpan.className = "kr-cal-holiday-label";
        holSpan.textContent = holidayName;
        btn.title = `${iso} ${holidayName}`;
        btn.appendChild(holSpan);
      }

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        handleCalendarDateClick(iso);
      });
      el.calDaysGrid.appendChild(btn);
    }
  }

  function openKoreanCalendar(field) {
    calActiveField = field === "end" ? "end" : "start";
    const anchorStr = calActiveField === "end"
      ? state.endDate || state.startDate
      : state.startDate || state.endDate;
    const anchorDate = parseLocalDate(anchorStr) || new Date();
    calViewYear = anchorDate.getFullYear();
    calViewMonth = anchorDate.getMonth();

    el.koreanCalendarPopover.hidden = false;
    el.startDateTrigger.setAttribute("aria-expanded", calActiveField === "start" ? "true" : "false");
    el.endDateTrigger.setAttribute("aria-expanded", calActiveField === "end" ? "true" : "false");
    renderKoreanCalendar();
  }

  function closeKoreanCalendar() {
    el.koreanCalendarPopover.hidden = true;
    el.startDateTrigger.setAttribute("aria-expanded", "false");
    el.endDateTrigger.setAttribute("aria-expanded", "false");
    el.startDateTrigger.classList.remove("is-active-step");
    el.endDateTrigger.classList.remove("is-active-step");
  }

  function applyTripDatesUpdated() {
    showHint(el.dateErrorHint, "");
    const totalDays = getTotalDays();
    if (state.activeDay > totalDays) {
      state.activeDay = totalDays;
    }
    if (state.rentalCar) {
      state.rentalCar.linksDirty = true;
    }
    saveState();
    renderTripInfo();
    renderFlight();
    renderDomesticTransport();
    renderRentalCarPanel();
    renderHotels();
    renderAiItineraryPanel();
    renderWeatherBriefing();
    renderDayTabs();
    renderSchedules();
  }

  function handleCalendarDateClick(iso) {
    if (calActiveField === "start") {
      state.startDate = iso;
      if (state.endDate && state.endDate < state.startDate) {
        state.endDate = "";
        syncNextDayWorkdayFromEndDate();
      }
      calActiveField = "end";
      applyTripDatesUpdated();
      renderKoreanCalendar();
      return;
    }

    // 도착일 선택 단계
    if (state.startDate && iso < state.startDate) {
      state.startDate = iso;
      state.endDate = "";
      syncNextDayWorkdayFromEndDate();
      calActiveField = "end";
      applyTripDatesUpdated();
      renderKoreanCalendar();
      return;
    }

    state.endDate = iso;
    syncNextDayWorkdayFromEndDate();
    applyTripDatesUpdated();
    closeKoreanCalendar();
  }

  el.startDateTrigger.addEventListener("click", () => {
    if (!el.koreanCalendarPopover.hidden && calActiveField === "start") {
      closeKoreanCalendar();
    } else {
      openKoreanCalendar("start");
    }
  });

  el.endDateTrigger.addEventListener("click", () => {
    if (!el.koreanCalendarPopover.hidden && calActiveField === "end") {
      closeKoreanCalendar();
    } else {
      openKoreanCalendar("end");
    }
  });

  el.clearStartDateBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.startDate = "";
    applyTripDatesUpdated();
    if (!el.koreanCalendarPopover.hidden) renderKoreanCalendar();
  });

  el.clearEndDateBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.endDate = "";
    syncNextDayWorkdayFromEndDate();
    applyTripDatesUpdated();
    if (!el.koreanCalendarPopover.hidden) renderKoreanCalendar();
  });

  el.calPrevMonthBtn.addEventListener("click", () => {
    calViewMonth -= 1;
    if (calViewMonth < 0) {
      calViewMonth = 11;
      calViewYear -= 1;
    }
    renderKoreanCalendar();
  });

  el.calNextMonthBtn.addEventListener("click", () => {
    calViewMonth += 1;
    if (calViewMonth > 11) {
      calViewMonth = 0;
      calViewYear += 1;
    }
    renderKoreanCalendar();
  });

  el.calTodayBtn.addEventListener("click", () => {
    const now = new Date();
    calViewYear = now.getFullYear();
    calViewMonth = now.getMonth();
    renderKoreanCalendar();
  });

  el.calClearBtn.addEventListener("click", () => {
    state.startDate = "";
    state.endDate = "";
    syncNextDayWorkdayFromEndDate();
    calActiveField = "start";
    applyTripDatesUpdated();
    renderKoreanCalendar();
  });

  el.calCloseBtn.addEventListener("click", closeKoreanCalendar);

  document.addEventListener("click", (e) => {
    if (!el.koreanCalendarPopover.hidden && !el.tripDatesWrap.contains(e.target)) {
      closeKoreanCalendar();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.koreanCalendarPopover.hidden) {
      closeKoreanCalendar();
    }
  });

  el.nextDayWorkdayToggle.addEventListener("change", () => {
    state.nextDayWorkday = Boolean(el.nextDayWorkdayToggle.checked);
    state.nextDayWorkdayManual = true;
    saveState();
    renderTripInfo();
  });

  function updateAdultsCount(delta) {
    const current = Math.max(1, Math.min(8, Number(state.adults) || 1));
    const next = Math.max(1, Math.min(8, current + delta));
    if (next === current) return;
    state.adults = next;
    recalculateMealExpensesForAdults(next);
    recalculateAdmissionExpensesForAdults(next);
    if (state.rentalCar) {
      state.rentalCar.linksDirty = true;
    }
    saveState();
    renderTripInfo();
    renderFlight();
    renderDomesticTransport();
    renderRentalCarPanel();
    renderHotels();
    renderAiItineraryPanel();
    renderExpenses();
  }

  el.adultsDecreaseBtn.addEventListener("click", () => updateAdultsCount(-1));
  el.adultsIncreaseBtn.addEventListener("click", () => updateAdultsCount(1));

  function searchAirports(rawQuery, popularCodes, maxResults = 12) {
    const trimmed = (rawQuery || "").trim();
    const isFullLabel = WORLD_AIRPORTS.some((a) => a.label === trimmed);

    if (!trimmed || isFullLabel) {
      const popular = popularCodes
        .map((code) => WORLD_AIRPORTS.find((a) => a.code === code))
        .filter(Boolean);
      return popular.slice(0, maxResults);
    }

    const q = trimmed.toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);

    const scored = [];
    for (let i = 0; i < WORLD_AIRPORTS.length; i += 1) {
      const airport = WORLD_AIRPORTS[i];
      let matchedAll = true;
      for (let t = 0; t < tokens.length; t += 1) {
        if (!airport.searchText.includes(tokens[t])) {
          matchedAll = false;
          break;
        }
      }
      if (!matchedAll) continue;

      let score = 30;
      const codeLower = airport.code.toLowerCase();
      const nameKoLower = airport.nameKo.toLowerCase();
      const countryLower = airport.countryKo.toLowerCase();
      const nameEnLower = airport.nameEn.toLowerCase();

      if (codeLower === q) score = 100;
      else if (codeLower.startsWith(q)) score = 85;
      else if (nameKoLower.startsWith(q)) score = 75;
      else if (countryLower.startsWith(q)) score = 60;
      else if (nameEnLower.startsWith(q)) score = 55;

      scored.push({ airport, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxResults).map((entry) => entry.airport);
  }

  function setupAirportAutocomplete({ combobox, input, dropdown, popularCodes, onSelectValue }) {
    let currentOptions = [];
    let highlightedIndex = -1;

    function closeDropdown() {
      dropdown.hidden = true;
      input.setAttribute("aria-expanded", "false");
      highlightedIndex = -1;
    }

    function selectValue(value) {
      input.value = value;
      onSelectValue(value);
      closeDropdown();
    }

    function updateHighlight() {
      const optionEls = dropdown.querySelectorAll(".airport-option");
      optionEls.forEach((optEl, idx) => {
        const active = idx === highlightedIndex;
        optEl.classList.toggle("is-highlighted", active);
        optEl.setAttribute("aria-selected", active ? "true" : "false");
        if (active) {
          optEl.scrollIntoView({ block: "nearest" });
        }
      });
    }

    function openDropdown(query) {
      const matches = searchAirports(query, popularCodes);
      currentOptions = matches.map((a) => ({
        value: a.label,
        code: a.code,
        title: `${a.nameKo} (${a.countryKo})`,
        sub: a.nameEn,
      }));

      const trimmed = (query || "").trim();
      if (currentOptions.length === 0 && /^[A-Za-z]{3}$/.test(trimmed)) {
        const upper = trimmed.toUpperCase();
        currentOptions = [
          {
            value: upper,
            code: upper,
            title: `직접 입력 코드 사용 (${upper})`,
            sub: "3자리 IATA 공항 코드",
          },
        ];
      }

      dropdown.innerHTML = "";
      highlightedIndex = currentOptions.length > 0 ? 0 : -1;

      if (currentOptions.length === 0) {
        const emptyLi = document.createElement("li");
        emptyLi.className = "airport-empty-option";
        emptyLi.textContent = "일치하는 공항이 없습니다. 3자리 영문 코드를 직접 입력할 수도 있습니다.";
        dropdown.appendChild(emptyLi);
      } else {
        currentOptions.forEach((opt, idx) => {
          const li = document.createElement("li");
          li.className = "airport-option" + (idx === 0 ? " is-highlighted" : "");
          li.setAttribute("role", "option");
          li.setAttribute("aria-selected", idx === 0 ? "true" : "false");

          const codeSpan = document.createElement("span");
          codeSpan.className = "airport-option-code";
          codeSpan.textContent = opt.code;

          const infoDiv = document.createElement("div");
          infoDiv.className = "airport-option-info";

          const titleSpan = document.createElement("span");
          titleSpan.className = "airport-option-title";
          titleSpan.textContent = opt.title;

          const subSpan = document.createElement("span");
          subSpan.className = "airport-option-sub";
          subSpan.textContent = opt.sub;

          infoDiv.appendChild(titleSpan);
          infoDiv.appendChild(subSpan);
          li.appendChild(codeSpan);
          li.appendChild(infoDiv);

          li.addEventListener("mousedown", (e) => {
            e.preventDefault();
            selectValue(opt.value);
          });

          dropdown.appendChild(li);
        });
      }

      dropdown.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    input.addEventListener("focus", () => {
      openDropdown(input.value);
    });

    input.addEventListener("input", () => {
      openDropdown(input.value);
    });

    input.addEventListener("keydown", (e) => {
      if (dropdown.hidden) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          openDropdown(input.value);
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (currentOptions.length > 0) {
          highlightedIndex = (highlightedIndex + 1) % currentOptions.length;
          updateHighlight();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (currentOptions.length > 0) {
          highlightedIndex = (highlightedIndex - 1 + currentOptions.length) % currentOptions.length;
          updateHighlight();
        }
      } else if (e.key === "Enter") {
        if (highlightedIndex >= 0 && currentOptions[highlightedIndex]) {
          e.preventDefault();
          selectValue(currentOptions[highlightedIndex].value);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeDropdown();
      }
    });

    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!combobox.contains(document.activeElement)) {
          closeDropdown();
        }
      }, 120);
    });

    document.addEventListener("click", (e) => {
      if (!combobox.contains(e.target)) {
        closeDropdown();
      }
    });
  }

  // 이벤트 핸들러: 항공권 조회 및 확정
  el.departureAirport.addEventListener("input", (e) => {
    state.flight.departure = e.target.value;
    showHint(el.flightSearchHint, "");
    saveState();
  });

  el.arrivalAirport.addEventListener("input", (e) => {
    state.flight.arrival = e.target.value;
    syncCityFromArrivalAirport();
    showHint(el.flightSearchHint, "");
    saveState();
    renderHotels();
    renderAiItineraryPanel();
  });

  setupAirportAutocomplete({
    combobox: el.departureCombobox,
    input: el.departureAirport,
    dropdown: el.departureDropdown,
    popularCodes: POPULAR_DEPARTURE_CODES,
    onSelectValue: (val) => {
      state.flight.departure = val;
      showHint(el.flightSearchHint, "");
      saveState();
    },
  });

  setupAirportAutocomplete({
    combobox: el.arrivalCombobox,
    input: el.arrivalAirport,
    dropdown: el.arrivalDropdown,
    popularCodes: POPULAR_ARRIVAL_CODES,
    onSelectValue: (val) => {
      state.flight.arrival = val;
      syncCityFromArrivalAirport();
      showHint(el.flightSearchHint, "");
      saveState();
      renderHotels();
      renderAiItineraryPanel();
    },
  });

  el.flightSearchBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      showHint(el.flightSearchHint, "");

      const start = parseLocalDate(state.startDate);
      const end = parseLocalDate(state.endDate);
      if (!start || !end) {
        showHint(el.flightSearchHint, "먼저 상단 '여행 기본 정보'에서 출발일과 도착일을 입력해 주세요.");
        openKoreanCalendar(!start ? "start" : "end");
        return;
      }

      const depCode = extractAirportCode(state.flight.departure);
      if (!depCode) {
        showHint(el.flightSearchHint, "출발 공항의 3자리 영문 코드를 선택하거나 입력해 주세요. (예: ICN)");
        el.departureAirport.focus();
        return;
      }

      const arrCode = extractAirportCode(state.flight.arrival);
      if (!arrCode) {
        showHint(el.flightSearchHint, "도착 공항의 3자리 영문 코드를 선택하거나 입력해 주세요. (예: NRT)");
        el.arrivalAirport.focus();
        return;
      }

      const provider = btn.getAttribute("data-flight-provider");
      const currentAdults = getCurrentAdults();
      const url = buildFlightSearchUrl(provider, depCode, arrCode, state.startDate, state.endDate, currentAdults);
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    });
  });

  function collectTripContextForAI() {
    const totalDays = getTotalDays();
    const tripNights = Math.max(0, totalDays - 1);

    const day1List = Array.isArray(state.schedulesByDay["1"]) ? state.schedulesByDay["1"] : [];
    const day1Timed = day1List.map((s) => s.time).filter(Boolean).sort((a, b) => a.localeCompare(b));
    const day1FirstScheduleTime = day1Timed[0] || "";

    const lastDayKey = String(totalDays);
    const lastDayList = Array.isArray(state.schedulesByDay[lastDayKey]) ? state.schedulesByDay[lastDayKey] : [];
    const lastDayTimed = lastDayList.map((s) => s.time).filter(Boolean).sort((a, b) => a.localeCompare(b));
    const lastDayLastScheduleTime = lastDayTimed[lastDayTimed.length - 1] || "";

    const expenses = state.expenses.map((item) => ({
      title: item.title,
      amount: Number(item.amount) || 0,
    }));
    const totalExpenses = expenses.reduce((sum, item) => sum + item.amount, 0);

    return {
      tripNights,
      tripDays: totalDays,
      day1FirstScheduleTime,
      lastDayLastScheduleTime,
      expenses,
      totalExpenses,
    };
  }

  function setAiResultsCollapsed(collapsed) {
    isAiResultsCollapsed = Boolean(collapsed);
    el.aiRecommendList.hidden = isAiResultsCollapsed;
    el.aiResultsWrap.classList.toggle("is-collapsed", isAiResultsCollapsed);
    el.aiResultsToggleBtn.textContent = isAiResultsCollapsed ? "추천 목록 펼치기 ▼" : "목록 접기 ▲";
    el.aiResultsToggleBtn.setAttribute("aria-expanded", isAiResultsCollapsed ? "false" : "true");
  }

  el.aiResultsToggleBtn.addEventListener("click", () => {
    setAiResultsCollapsed(!isAiResultsCollapsed);
  });

  function selectRecommendedFlight(rec) {
    state.flight.airline = rec.airline || "";
    state.flight.outboundTime = rec.outboundTime || "";
    state.flight.inboundTime = rec.inboundTime || "";
    state.flight.price =
      rec.priceKrw !== null && rec.priceKrw !== undefined && !Number.isNaN(Number(rec.priceKrw))
        ? Math.round(Number(rec.priceKrw))
        : null;
    state.flight.googleFlightsUrl =
      typeof rec.googleFlightsUrl === "string" && /^https?:\/\//i.test(rec.googleFlightsUrl)
        ? rec.googleFlightsUrl
        : "";
    state.flight.confirmed = true;
    isEditingFlight = false;

    if (state.flight.price !== null) {
      syncFlightExpense();
    }

    setAiResultsCollapsed(true);
    showHint(el.flightConfirmHint, "");
    saveState();
    renderFlight();
    renderExpenses();

    el.confirmedFlightBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderAiRecommendations(data, { preserveCollapsed = false } = {}) {
    const list = Array.isArray(data.recommendations) ? data.recommendations : [];
    const adults = Math.max(1, Math.min(8, Number(data.adults || state.adults) || 1));
    el.aiRecommendList.innerHTML = "";

    if (list.length === 0) {
      el.aiResultsWrap.hidden = true;
      if (el.flightUsedModelBadge) el.flightUsedModelBadge.hidden = true;
      showHint(el.aiRecommendError, "추천할 수 있는 항공편 결과를 찾지 못했습니다.");
      return;
    }

    el.aiResultsTitle.textContent =
      data.source === "screenshots"
        ? "스크린샷 AI 가성비 추천 TOP 5"
        : "AI 맞춤 가성비 추천 TOP 5";
    el.aiResultsSummary.textContent = data.summary || "일정·소요 시간·가격을 종합 분석한 추천 결과입니다.";
    el.aiResultsMeta.textContent = `성인 ${adults}명 · ${data.totalFound || list.length}개 중 TOP ${list.length}`;
    if (el.flightUsedModelBadge) {
      const modelLabel = formatUsedModelLabel(data);
      if (modelLabel) {
        el.flightUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
        el.flightUsedModelBadge.hidden = false;
      } else {
        el.flightUsedModelBadge.textContent = "";
        el.flightUsedModelBadge.hidden = true;
      }
    }

    list.forEach((rec) => {
      const li = document.createElement("li");
      li.className = "ai-flight-card" + (rec.rank === 1 ? " is-top-rank" : "");

      const topDiv = document.createElement("div");
      topDiv.className = "ai-flight-top";

      const badgesDiv = document.createElement("div");
      badgesDiv.className = "ai-flight-badges";

      const rankBadge = document.createElement("span");
      rankBadge.className = "rank-badge" + (rec.rank === 1 ? " is-rank-1" : "");
      rankBadge.textContent = `${rec.rank}위`;

      const scoreBadge = document.createElement("span");
      scoreBadge.className = "score-badge";
      scoreBadge.textContent = `가성비 ${rec.score}점`;

      const stopBadge = document.createElement("span");
      stopBadge.className = "stop-badge";
      stopBadge.textContent = rec.stopLabel || "직항";

      const airlineSpan = document.createElement("strong");
      airlineSpan.className = "ai-flight-airline";
      airlineSpan.textContent = rec.airline || "항공사 정보 없음";

      badgesDiv.appendChild(rankBadge);
      badgesDiv.appendChild(scoreBadge);
      badgesDiv.appendChild(stopBadge);
      badgesDiv.appendChild(airlineSpan);

      const priceWrap = document.createElement("div");
      priceWrap.className = "ai-flight-price-wrap";

      const priceStrong = document.createElement("strong");
      priceStrong.className = "ai-flight-price";

      if (rec.priceKrw !== null && rec.priceKrw !== undefined) {
        if (adults >= 2) {
          priceStrong.textContent = `${adults}명 총 ${formatCurrency(rec.priceKrw)}`;
          priceWrap.appendChild(priceStrong);

          const perPerson =
            rec.perPersonPrice !== null && rec.perPersonPrice !== undefined && rec.perPersonPrice > 0
              ? rec.perPersonPrice
              : Math.round(rec.priceKrw / adults);
          const priceSub = document.createElement("span");
          priceSub.className = "ai-flight-price-sub";
          priceSub.textContent = `1인 약 ${formatCurrency(perPerson)}`;
          priceWrap.appendChild(priceSub);
        } else {
          priceStrong.textContent = formatCurrency(rec.priceKrw);
          priceWrap.appendChild(priceStrong);
        }
      } else {
        priceStrong.textContent = "가격 미정";
        priceWrap.appendChild(priceStrong);
      }

      topDiv.appendChild(badgesDiv);
      topDiv.appendChild(priceWrap);

      const scheduleGrid = document.createElement("div");
      scheduleGrid.className = "ai-flight-schedule-grid";

      const cells = [
        { label: "가는 편", value: rec.outboundTime || "-" },
        { label: "오는 편", value: rec.inboundTime || "-" },
        { label: "소요 시간", value: rec.durationText || "-" },
      ];

      cells.forEach(({ label, value }) => {
        const cell = document.createElement("div");
        cell.className = "ai-schedule-cell";

        const labelEl = document.createElement("span");
        labelEl.className = "ai-schedule-label";
        labelEl.textContent = label;

        const valEl = document.createElement("span");
        valEl.className = "ai-schedule-value";
        valEl.textContent = value;

        cell.appendChild(labelEl);
        cell.appendChild(valEl);
        scheduleGrid.appendChild(cell);
      });

      const bottomDiv = document.createElement("div");
      bottomDiv.className = "ai-flight-bottom";

      const reasonP = document.createElement("p");
      reasonP.className = "ai-flight-reason";
      reasonP.textContent = rec.reason || "일정과 가격 균형이 우수한 항공편입니다.";

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "ai-flight-actions";

      if (rec.googleFlightsUrl && /^https?:\/\//i.test(rec.googleFlightsUrl)) {
        const linkBtn = document.createElement("a");
        linkBtn.className = "btn-google-flight-link";
        linkBtn.href = rec.googleFlightsUrl;
        linkBtn.target = "_blank";
        linkBtn.rel = "noopener noreferrer";
        linkBtn.textContent = "구글 항공권 보기 ↗";
        actionsDiv.appendChild(linkBtn);
      }

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "btn-select-ai-flight";
      selectBtn.textContent = "이 항공편 선택";
      selectBtn.addEventListener("click", () => selectRecommendedFlight(rec));
      actionsDiv.appendChild(selectBtn);

      bottomDiv.appendChild(reasonP);
      bottomDiv.appendChild(actionsDiv);

      li.appendChild(topDiv);
      li.appendChild(scheduleGrid);
      li.appendChild(bottomDiv);
      el.aiRecommendList.appendChild(li);
    });

    const collapsedState = preserveCollapsed ? Boolean(state.flight?.confirmed) : false;
    setAiResultsCollapsed(collapsedState);
    el.aiResultsWrap.hidden = false;
  }

  el.aiRecommendBtn.addEventListener("click", async () => {
    showHint(el.flightSearchHint, "");
    showHint(el.aiRecommendError, "");

    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    if (!start || !end) {
      showHint(el.aiRecommendError, "먼저 상단 '여행 기본 정보'에서 출발일과 도착일을 입력해 주세요.");
      openKoreanCalendar(!start ? "start" : "end");
      return;
    }

    const depCode = extractAirportCode(state.flight.departure);
    if (!depCode) {
      showHint(el.aiRecommendError, "출발 공항을 선택하거나 3자리 영문 코드를 입력해 주세요. (예: ICN)");
      el.departureAirport.focus();
      return;
    }

    const arrCode = extractAirportCode(state.flight.arrival);
    if (!arrCode) {
      showHint(el.aiRecommendError, "도착 공항을 선택하거나 3자리 영문 코드를 입력해 주세요. (예: KKJ)");
      el.arrivalAirport.focus();
      return;
    }

    if (window.location.protocol === "file:") {
      showHint(
        el.aiRecommendError,
        "AI 항공권 추천은 로컬 서버가 필요합니다. 폴더 안의 '실행하기.bat'을 실행해 http://localhost:3000 으로 접속해 주세요."
      );
      return;
    }

    el.aiRecommendBtn.disabled = true;
    el.analyzeScreenshotsBtn.disabled = true;
    el.aiRecommendBtnText.textContent = "실시간 항공편 조회 및 AI 분석 중...";
    el.aiLoadingTitle.textContent = "실시간 항공편 조회 및 AI 가성비 분석 중...";
    el.aiLoadingDesc.textContent = "일정·비행 시간·가격을 종합해 최적의 1~5위 항공편을 찾고 있습니다.";
    el.aiRecommendLoading.hidden = false;
    setAiResultsCollapsed(false);
    el.aiResultsWrap.hidden = true;

    try {
      const tripContext = collectTripContextForAI();
      const response = await fetch("/api/recommend-flights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departureCode: depCode,
          arrivalCode: arrCode,
          startDate: state.startDate,
          endDate: state.endDate,
          adults: Math.max(1, Math.min(8, Number(state.adults) || 1)),
          nextDayWorkday: Boolean(state.nextDayWorkday),
          ...tripContext,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "항공권 추천 분석에 실패했습니다.");
      }

      state.flight.aiResult = data;
      saveState();
      renderAiRecommendations(data);
    } catch (err) {
      const msg =
        err && err.message === "Failed to fetch"
          ? "로컬 백엔드 서버(http://localhost:3000)에 연결할 수 없습니다. '실행하기.bat'으로 서버를 실행해 주세요."
          : err.message || "항공권 추천 중 오류가 발생했습니다.";
      showHint(el.aiRecommendError, msg);
    } finally {
      el.aiRecommendBtn.disabled = false;
      el.analyzeScreenshotsBtn.disabled = uploadedScreenshots.length === 0;
      el.aiRecommendBtnText.textContent = "AI 맞춤 가성비 항공권 추천받기";
      el.aiRecommendLoading.hidden = true;
    }
  });

  // 스크린샷 기반 AI 항공권 비교 기능
  function readFileAsOptimizedBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const img = new Image();
        img.onerror = () => {
          const commaIdx = dataUrl.indexOf(",");
          resolve({
            mimeType: file.type || "image/png",
            dataUrl,
            base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
          });
        };
        img.onload = () => {
          const maxSide = 2000;
          if (img.width <= maxSide && img.height <= maxSide) {
            const commaIdx = dataUrl.indexOf(",");
            resolve({
              mimeType: file.type || "image/png",
              dataUrl,
              base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
            });
            return;
          }
          const scale = Math.min(maxSide / img.width, maxSide / img.height);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressedUrl = canvas.toDataURL("image/jpeg", 0.88);
          const commaIdx = compressedUrl.indexOf(",");
          resolve({
            mimeType: "image/jpeg",
            dataUrl: compressedUrl,
            base64: commaIdx >= 0 ? compressedUrl.slice(commaIdx + 1) : compressedUrl,
          });
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderScreenshotThumbs() {
    const count = uploadedScreenshots.length;
    el.screenshotCountText.textContent = `${count} / ${MAX_SCREENSHOTS}장`;
    el.clearScreenshotsBtn.hidden = count === 0;
    el.analyzeScreenshotsBtn.disabled = count === 0;
    el.screenshotThumbGrid.hidden = count === 0;
    el.screenshotThumbGrid.innerHTML = "";

    uploadedScreenshots.forEach((shot, idx) => {
      const li = document.createElement("li");
      li.className = "screenshot-thumb-item";

      const img = document.createElement("img");
      img.className = "screenshot-thumb-img";
      img.src = shot.dataUrl;
      img.alt = shot.name || `첨부 스크린샷 ${idx + 1}`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "screenshot-thumb-remove";
      removeBtn.setAttribute("aria-label", `스크린샷 ${idx + 1} 삭제`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        uploadedScreenshots = uploadedScreenshots.filter((item) => item.id !== shot.id);
        showHint(el.aiRecommendError, "");
        renderScreenshotThumbs();
      });

      li.appendChild(img);
      li.appendChild(removeBtn);
      el.screenshotThumbGrid.appendChild(li);
    });
  }

  async function addScreenshotFiles(fileList) {
    showHint(el.aiRecommendError, "");
    const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (files.length === 0) {
      showHint(el.aiRecommendError, "이미지 파일(PNG, JPG, WEBP 등)만 첨부할 수 있습니다.");
      return;
    }

    const remaining = MAX_SCREENSHOTS - uploadedScreenshots.length;
    if (remaining <= 0) {
      showHint(el.aiRecommendError, `스크린샷은 최대 ${MAX_SCREENSHOTS}장까지 첨부할 수 있습니다.`);
      return;
    }

    const targets = files.slice(0, remaining);
    if (files.length > remaining) {
      showHint(el.aiRecommendError, `최대 ${MAX_SCREENSHOTS}장까지만 첨부되어 일부 이미지는 제외되었습니다.`);
    }

    for (const file of targets) {
      try {
        const processed = await readFileAsOptimizedBase64(file);
        uploadedScreenshots.push({
          id: generateId(),
          name: file.name || "클립보드 이미지",
          mimeType: processed.mimeType,
          dataUrl: processed.dataUrl,
          base64: processed.base64,
        });
      } catch {
        showHint(el.aiRecommendError, "일부 이미지를 읽는 중 오류가 발생했습니다.");
      }
    }

    renderScreenshotThumbs();
  }

  el.selectScreenshotBtn.addEventListener("click", () => {
    el.screenshotFileInput.click();
  });

  el.screenshotFileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      addScreenshotFiles(e.target.files);
    }
    e.target.value = "";
  });

  ["dragenter", "dragover"].forEach((evtName) => {
    el.screenshotDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.screenshotDropzone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((evtName) => {
    el.screenshotDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.screenshotDropzone.classList.remove("is-dragover");
    });
  });

  el.screenshotDropzone.addEventListener("drop", (e) => {
    const dtFiles = e.dataTransfer?.files;
    if (dtFiles && dtFiles.length > 0) {
      addScreenshotFiles(dtFiles);
    }
  });

  document.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    const pastedImages = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === "file" && item.type && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }

    if (pastedImages.length > 0) {
      e.preventDefault();
      const activeEl = document.activeElement;
      if (el.hotelScreenshotPanel && el.hotelScreenshotPanel.contains(activeEl)) {
        addHotelScreenshotFiles(pastedImages);
      } else if (currentMode === "domestic") {
        addDomScreenshotFiles(pastedImages);
      } else {
        addScreenshotFiles(pastedImages);
      }
    }
  });

  el.clearScreenshotsBtn.addEventListener("click", () => {
    uploadedScreenshots = [];
    showHint(el.aiRecommendError, "");
    renderScreenshotThumbs();
  });

  el.analyzeScreenshotsBtn.addEventListener("click", async () => {
    showHint(el.flightSearchHint, "");
    showHint(el.aiRecommendError, "");

    if (uploadedScreenshots.length === 0) {
      showHint(el.aiRecommendError, "분석할 항공권 스크린샷을 1장 이상 첨부해 주세요.");
      return;
    }

    if (window.location.protocol === "file:") {
      showHint(
        el.aiRecommendError,
        "스크린샷 AI 분석은 로컬 서버가 필요합니다. 폴더 안의 '실행하기.bat'을 실행해 http://localhost:3000 으로 접속해 주세요."
      );
      return;
    }

    const depCode = extractAirportCode(state.flight.departure);
    const arrCode = extractAirportCode(state.flight.arrival);

    el.aiRecommendBtn.disabled = true;
    el.analyzeScreenshotsBtn.disabled = true;
    el.analyzeScreenshotsBtnText.textContent = "스크린샷 분석 및 가성비 계산 중...";
    el.aiLoadingTitle.textContent = `스크린샷 ${uploadedScreenshots.length}장 AI 멀티모달 분석 중...`;
    el.aiLoadingDesc.textContent = "항공편 추출·중복 제거·인원 기준 가격 계산·출근일 규칙을 적용하고 있습니다.";
    el.aiRecommendLoading.hidden = false;
    setAiResultsCollapsed(false);
    el.aiResultsWrap.hidden = true;

    try {
      const tripContext = collectTripContextForAI();
      const response = await fetch("/api/analyze-flight-screenshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images: uploadedScreenshots.map((shot) => ({
            mimeType: shot.mimeType,
            data: shot.base64,
          })),
          departureCode: depCode,
          arrivalCode: arrCode,
          startDate: state.startDate,
          endDate: state.endDate,
          adults: Math.max(1, Math.min(8, Number(state.adults) || 1)),
          nextDayWorkday: Boolean(state.nextDayWorkday),
          ...tripContext,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "스크린샷 항공권 분석에 실패했습니다.");
      }

      state.flight.aiResult = data;
      saveState();
      renderAiRecommendations(data);
    } catch (err) {
      const msg =
        err && err.message === "Failed to fetch"
          ? "로컬 백엔드 서버(http://localhost:3000)에 연결할 수 없습니다. '실행하기.bat'으로 서버를 실행해 주세요."
          : err.message || "스크린샷 분석 중 오류가 발생했습니다.";
      showHint(el.aiRecommendError, msg);
    } finally {
      el.aiRecommendBtn.disabled = false;
      el.analyzeScreenshotsBtn.disabled = uploadedScreenshots.length === 0;
      el.analyzeScreenshotsBtnText.textContent = "올린 스크린샷으로 AI 가성비 분석하기";
      el.aiRecommendLoading.hidden = true;
    }
  });

  el.flightConfirmForm.addEventListener("submit", (e) => {
    e.preventDefault();
    showHint(el.flightConfirmHint, "");

    const airline = el.flightAirline.value.trim();
    const outboundTime = el.flightOutboundTime.value.trim();
    const inboundTime = el.flightInboundTime.value.trim();
    const rawPrice = el.flightPrice.value.trim();

    if (!airline && !outboundTime && !inboundTime && rawPrice === "") {
      showHint(el.flightConfirmHint, "항공사명, 시간 또는 항공권 총액 중 하나 이상 입력해 주세요.");
      el.flightAirline.focus();
      return;
    }

    let parsedPrice = null;
    if (rawPrice !== "") {
      const num = Number(rawPrice);
      if (Number.isNaN(num) || num < 0) {
        showHint(el.flightConfirmHint, "올바른 항공권 총액(0원 이상)을 입력해 주세요.");
        el.flightPrice.focus();
        return;
      }
      parsedPrice = Math.round(num);
    }

    state.flight.airline = airline;
    state.flight.outboundTime = outboundTime;
    state.flight.inboundTime = inboundTime;
    state.flight.price = parsedPrice;
    state.flight.confirmed = true;
    isEditingFlight = false;

    if (parsedPrice !== null) {
      syncFlightExpense();
    }

    saveState();
    renderFlight();
    renderExpenses();
  });

  el.flightCollapseBtn.addEventListener("click", () => {
    state.flightCollapsed = !Boolean(state.flightCollapsed);
    saveState();
    updateSectionCollapseUI("flight");

    const flightAiResult = state.flight?.aiResult;
    if (flightAiResult && Array.isArray(flightAiResult.recommendations) && flightAiResult.recommendations.length > 0) {
      renderAiRecommendations(flightAiResult, { preserveCollapsed: true });
    } else {
      el.aiResultsWrap.hidden = true;
      el.aiRecommendList.innerHTML = "";
    }
  });

  el.domTransportCollapseBtn.addEventListener("click", () => {
    state.domTransportCollapsed = !Boolean(state.domTransportCollapsed);
    saveState();
    updateSectionCollapseUI("domTransport");

    const domAiResult = state.domesticTransport?.aiResult;
    if (domAiResult && Array.isArray(domAiResult.recommendations) && domAiResult.recommendations.length > 0) {
      renderDomAiRecommendations(domAiResult, { preserveCollapsed: true });
    } else {
      el.domAiResultsWrap.hidden = true;
      el.domAiRecommendList.innerHTML = "";
    }
  });

  el.hotelCollapseBtn.addEventListener("click", () => {
    state.hotelCollapsed = !Boolean(state.hotelCollapsed);
    saveState();
    updateSectionCollapseUI("hotel");
  });

  el.checklistCollapseBtn.addEventListener("click", () => {
    state.checklistCollapsed = !Boolean(state.checklistCollapsed);
    saveState();
    updateSectionCollapseUI("checklist");
  });

  el.dedupeChecklistBtn.addEventListener("click", dedupeChecklistItems);

  el.editConfirmedFlightBtn.addEventListener("click", () => {
    expandSectionIfCollapsed("flight");
    isEditingFlight = true;
    showHint(el.flightConfirmHint, "");
    renderFlight();
    el.flightAirline.focus();
  });

  el.cancelFlightEditBtn.addEventListener("click", () => {
    isEditingFlight = false;
    showHint(el.flightConfirmHint, "");
    renderFlight();
  });

  el.clearConfirmedFlightBtn.addEventListener("click", () => {
    state.flight.confirmed = false;
    state.flight.googleFlightsUrl = "";
    state.expenses = state.expenses.filter((item) => item.source !== "flight");
    isEditingFlight = false;
    showHint(el.flightConfirmHint, "");
    saveState();
    renderFlight();
    renderExpenses();
  });

  // 이벤트 핸들러: 일정 추가·수정·삭제
  el.scheduleForm.addEventListener("submit", (e) => {
    e.preventDefault();
    showHint(el.scheduleErrorHint, "");

    const time = el.scheduleTime.value.trim();
    const place = el.schedulePlace.value.trim();
    const memo = el.scheduleMemo.value.trim();
    const paymentType = el.schedulePaymentType?.value || "card_ok";
    const rawCashCost = Number(el.scheduleCashCost?.value || 0);
    const estimatedCashPerPersonKRW =
      paymentType === "card_ok" ? 0 : Math.max(0, Math.round(Number.isFinite(rawCashCost) ? rawCashCost : 0));
    const rawAdmissionCost = Number(el.scheduleAdmissionCost?.value || 0);
    const estimatedAdmissionPerPersonKRW = Math.max(
      0,
      Math.round(Number.isFinite(rawAdmissionCost) ? rawAdmissionCost : 0)
    );

    if (!place) {
      showHint(el.scheduleErrorHint, "장소명을 입력해 주세요.");
      el.schedulePlace.focus();
      return;
    }

    const dayKey = String(state.activeDay);
    if (!Array.isArray(state.schedulesByDay[dayKey])) {
      state.schedulesByDay[dayKey] = [];
    }

    const newItem = {
      id: generateId(),
      time,
      place,
      memo,
      paymentType,
      estimatedCashPerPersonKRW,
      estimatedAdmissionPerPersonKRW,
      admissionNote:
        estimatedAdmissionPerPersonKRW > 0
          ? `1인 약 ${estimatedAdmissionPerPersonKRW.toLocaleString("ko-KR")}원`
          : "",
      transitFromPrev: "",
    };

    const newIdx = state.schedulesByDay[dayKey].length;
    state.schedulesByDay[dayKey].push(newItem);
    if (estimatedAdmissionPerPersonKRW > 0) {
      upsertAdmissionExpenseForScheduleItem(dayKey, newIdx, newItem);
    }

    el.scheduleTime.value = "";
    el.schedulePlace.value = "";
    el.scheduleMemo.value = "";
    if (el.schedulePaymentType) el.schedulePaymentType.value = "card_ok";
    if (el.scheduleCashCost) el.scheduleCashCost.value = "";
    if (el.scheduleAdmissionCost) el.scheduleAdmissionCost.value = "0";

    // 일정 추가 완료 후 폼을 다시 접어 타임라인이 바로 보이도록 유지
    isScheduleFormOpen = false;

    saveState();
    renderSchedules();
    renderExpenses();
  });

  el.toggleScheduleFormBtn.addEventListener("click", () => {
    isScheduleFormOpen = !isScheduleFormOpen;
    renderSchedules();
    if (isScheduleFormOpen && el.schedulePlace) {
      el.schedulePlace.focus();
    }
  });

  function deleteSchedule(dayKey, id) {
    if (!Array.isArray(state.schedulesByDay[dayKey])) return;
    const idx = state.schedulesByDay[dayKey].findIndex((item) => item.id === id);
    if (idx >= 0) {
      const targetItem = state.schedulesByDay[dayKey][idx];
      removeMealExpenseForScheduleItem(dayKey, targetItem, idx);
      removeAdmissionExpenseForScheduleItem(dayKey, targetItem, idx);
    }
    state.schedulesByDay[dayKey] = state.schedulesByDay[dayKey].filter((item) => item.id !== id);
    saveState();
    renderSchedules();
    renderExpenses();
  }

  function openEditModal(dayKey, id) {
    const list = state.schedulesByDay[dayKey] || [];
    const target = list.find((item) => item.id === id);
    if (!target) return;

    editingTarget = { dayKey, id };
    el.editScheduleTime.value = target.time || "";
    el.editSchedulePlace.value = target.place || "";
    el.editScheduleMemo.value = target.memo || "";
    if (el.editSchedulePaymentType) {
      el.editSchedulePaymentType.value = target.paymentType || "card_ok";
    }
    if (el.editScheduleCashCost) {
      el.editScheduleCashCost.value =
        Number(target.estimatedCashPerPersonKRW) > 0 ? String(target.estimatedCashPerPersonKRW) : "";
    }
    if (el.editScheduleAdmissionCost) {
      el.editScheduleAdmissionCost.value =
        Number(target.estimatedAdmissionPerPersonKRW) > 0 ? String(target.estimatedAdmissionPerPersonKRW) : "0";
    }
    showHint(el.editErrorHint, "");

    el.editModal.hidden = false;
    el.editSchedulePlace.focus();
  }

  function closeEditModal() {
    editingTarget = null;
    el.editModal.hidden = true;
    showHint(el.editErrorHint, "");
  }

  el.editScheduleForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!editingTarget) return;

    const place = el.editSchedulePlace.value.trim();
    if (!place) {
      showHint(el.editErrorHint, "장소명을 입력해 주세요.");
      el.editSchedulePlace.focus();
      return;
    }

    const list = state.schedulesByDay[editingTarget.dayKey];
    let updatedMealExpense = false;
    if (Array.isArray(list)) {
      const targetIdx = list.findIndex((item) => item.id === editingTarget.id);
      const target = targetIdx >= 0 ? list[targetIdx] : null;
      if (target) {
        const placeChanged = target.place !== place;
        const timeChanged = target.time !== el.editScheduleTime.value.trim();
        target.time = el.editScheduleTime.value.trim();
        target.place = place;
        target.memo = el.editScheduleMemo.value.trim();
        const editedPayType = el.editSchedulePaymentType?.value || "card_ok";
        const editedCashVal = Number(el.editScheduleCashCost?.value || 0);
        const editedAdmVal = Number(el.editScheduleAdmissionCost?.value || 0);
        target.paymentType = editedPayType;
        target.estimatedCashPerPersonKRW =
          editedPayType === "card_ok" ? 0 : Math.max(0, Math.round(Number.isFinite(editedCashVal) ? editedCashVal : 0));
        target.estimatedAdmissionPerPersonKRW = Math.max(
          0,
          Math.round(Number.isFinite(editedAdmVal) ? editedAdmVal : 0)
        );
        if (target.estimatedAdmissionPerPersonKRW > 0) {
          target.admissionNote = `1인 약 ${target.estimatedAdmissionPerPersonKRW.toLocaleString("ko-KR")}원`;
        } else if (String(target.admissionNote || "").includes("약")) {
          target.admissionNote = "";
        }
        upsertAdmissionExpenseForScheduleItem(editingTarget.dayKey, targetIdx, target);
        if (placeChanged) {
          target.lat = null;
          target.lng = null;
          if (Array.isArray(target.restaurantOptions)) {
            const matchedOpt = target.restaurantOptions.find((opt) => opt.name === place);
            target.selectedRestaurantRank = matchedOpt ? matchedOpt.rank : null;
            if (matchedOpt) {
              updatedMealExpense = upsertMealExpenseForScheduleItem(editingTarget.dayKey, targetIdx, target);
            }
          }
        } else if (timeChanged && target.mealExpenseSource) {
          updatedMealExpense = upsertMealExpenseForScheduleItem(editingTarget.dayKey, targetIdx, target);
        }
      }
    }

    saveState();
    renderSchedules();
    renderExpenses();
    closeEditModal();
  });

  el.closeEditModalBtn.addEventListener("click", closeEditModal);
  el.cancelEditBtn.addEventListener("click", closeEditModal);
  el.editModal.addEventListener("click", (e) => {
    if (e.target === el.editModal) closeEditModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.editModal.hidden) {
      closeEditModal();
    }
  });

  // 이벤트 핸들러: 준비물 체크리스트
  el.checklistForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = el.checklistInput.value.trim();
    if (!text) {
      el.checklistInput.focus();
      return;
    }

    const res = addChecklistItem(text, { allowAlert: true });
    if (!res.added) {
      el.checklistInput.focus();
      el.checklistInput.select();
      return;
    }

    el.checklistInput.value = "";
    el.checklistInput.focus();
    saveState();
    renderChecklist();
  });

  function toggleChecklistItem(id) {
    const target = state.checklist.find((item) => item.id === id);
    if (!target) return;
    target.done = !target.done;
    saveState();
    renderChecklist();
  }

  function deleteChecklistItem(id) {
    state.checklist = state.checklist.filter((item) => item.id !== id);
    saveState();
    renderChecklist();
  }

  // 이벤트 핸들러: 경비 기록장
  el.expenseFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeExpenseCategoryFilter = btn.getAttribute("data-expense-filter") || "all";
      renderExpenses();
    });
  });

  el.expenseModeTotalBtn.addEventListener("click", () => {
    if (state.expenseSplitMode === "total") return;
    state.expenseSplitMode = "total";
    showHint(el.expenseErrorHint, "");
    saveState();
    renderExpenses();
  });

  el.expenseModePerPersonBtn.addEventListener("click", () => {
    if (state.expenseSplitMode === "per_person") return;
    state.expenseSplitMode = "per_person";
    showHint(el.expenseErrorHint, "");
    saveState();
    renderExpenses();
  });

  el.clearMealExpensesBtn.addEventListener("click", () => {
    showHint(el.expenseErrorHint, "");
    const mealCount = state.expenses.filter(
      (item) => typeof item.source === "string" && item.source.startsWith("meal_")
    ).length;
    if (mealCount === 0) {
      showHint(el.expenseErrorHint, "삭제할 자동 등록 예상 식비 항목이 없습니다.");
      return;
    }
    state.expenses = state.expenses.filter(
      (item) => !(typeof item.source === "string" && item.source.startsWith("meal_"))
    );
    saveState();
    renderExpenses();
  });

  el.refreshMealExpensesBtn.addEventListener("click", () => {
    showHint(el.expenseErrorHint, "");
    const syncedCount = syncAllMealExpensesFromItinerary({ replaceExistingMealExpenses: true });
    if (syncedCount === 0) {
      showHint(el.expenseErrorHint, "현재 일정에 예상 식비가 포함된 추천 식당이 없습니다.");
      return;
    }
    saveState();
    renderExpenses();
  });

  el.clearAdmissionExpensesBtn.addEventListener("click", () => {
    showHint(el.expenseErrorHint, "");
    const admCount = state.expenses.filter(
      (item) => typeof item.source === "string" && item.source.startsWith("admission_")
    ).length;
    if (admCount === 0) {
      showHint(el.expenseErrorHint, "삭제할 자동 등록 예상 입장료 항목이 없습니다.");
      return;
    }
    state.expenses = state.expenses.filter(
      (item) => !(typeof item.source === "string" && item.source.startsWith("admission_"))
    );
    saveState();
    renderExpenses();
  });

  el.refreshAdmissionExpensesBtn.addEventListener("click", () => {
    showHint(el.expenseErrorHint, "");
    const syncedCount = syncAllAdmissionExpensesFromItinerary({ replaceExistingAdmissionExpenses: true });
    if (syncedCount === 0) {
      showHint(el.expenseErrorHint, "현재 일정에 유료 예상 입장료가 설정된 방문지가 없습니다.");
      return;
    }
    saveState();
    renderExpenses();
  });

  el.expenseForm.addEventListener("submit", (e) => {
    e.preventDefault();
    showHint(el.expenseErrorHint, "");

    const category = (el.expenseCategory?.value || "기타").trim();
    const paymentMethod = el.expensePaymentMethod?.value === "cash" ? "cash" : "card";
    const currency = el.expenseCurrency?.value || "KRW";
    const title = el.expenseTitle.value.trim();
    const rawAmount = el.expenseAmount.value.trim();
    const inputNum = Number(rawAmount);

    if (!title) {
      showHint(el.expenseErrorHint, "지출 항목명을 입력해 주세요.");
      el.expenseTitle.focus();
      return;
    }

    if (rawAmount === "" || Number.isNaN(inputNum) || inputNum < 0) {
      showHint(el.expenseErrorHint, "올바른 금액(0 이상)을 입력해 주세요.");
      el.expenseAmount.focus();
      return;
    }

    const amountKRW = convertCurrencyToKRW(inputNum, currency, getExchangeRates());

    state.expenses.push({
      id: generateId(),
      category,
      paymentMethod,
      originalCurrency: currency,
      originalAmount: inputNum,
      title,
      amount: amountKRW,
    });

    el.expenseTitle.value = "";
    el.expenseAmount.value = "";
    el.expenseTitle.focus();
    saveState();
    renderExpenses();
  });

  function deleteExpense(id) {
    state.expenses = state.expenses.filter((item) => item.id !== id);
    saveState();
    renderExpenses();
  }

  // 이벤트 핸들러: 숙소 조회 및 확정
  el.hotelWholeStayToggle.addEventListener("change", () => {
    state.hotels.wholeStayMode = Boolean(el.hotelWholeStayToggle.checked);
    isEditingHotel = false;
    showHint(el.hotelErrorHint, "");
    showHint(el.hotelConfirmHint, "");
    saveState();
    renderHotels();
  });

  el.hotelCity.addEventListener("input", (e) => {
    const key = state.hotels.activeNightKey || "1";
    const val = e.target.value;
    state.hotels.locationsByKey[key] = val;
    if (state.hotels.recommendedReasonsByKey?.[key]) {
      delete state.hotels.recommendedReasonsByKey[key];
      el.aiNightAreaReason.hidden = true;
    }
    if (key === "all") {
      state.hotels.city = val;
    }
    showHint(el.hotelErrorHint, "");
    saveState();
    renderHotels();
  });

  if (el.hotelSplitStayToggle) {
    el.hotelSplitStayToggle.addEventListener("change", () => {
      state.hotels.splitConsecutiveStay = Boolean(el.hotelSplitStayToggle.checked);
      saveState();
      renderHotels();
    });
  }

  el.applyHotelLocationAllBtn.addEventListener("click", () => {
    const key = state.hotels.activeNightKey || "1";
    const currentLoc = (el.hotelCity.value || "").trim();
    if (!currentLoc) {
      showHint(el.hotelErrorHint, "일괄 적용할 숙박 도시 또는 지역을 먼저 입력해 주세요.");
      el.hotelCity.focus();
      return;
    }
    const slots = getHotelNightSlots();
    slots.forEach((slot) => {
      state.hotels.locationsByKey[slot.key] = currentLoc;
      delete state.hotels.recommendedReasonsByKey[slot.key];
    });
    state.hotels.locationsByKey.all = currentLoc;
    state.hotels.city = currentLoc;
    showHint(el.hotelErrorHint, "");
    saveState();
    renderHotels();
  });

  el.hotelParkingPref.addEventListener("change", (e) => {
    state.hotels.parkingPref = e.target.value;
    saveState();
  });

  if (el.hotelDefaultRooms) {
    el.hotelDefaultRooms.addEventListener("change", (e) => {
      const val = Math.max(1, Math.min(4, Math.round(Number(e.target.value) || 1)));
      state.hotels.defaultRoomCount = val;
      state.hotels.defaultRoomsManual = true;
      saveState();
      renderHotels();
    });
  }

  if (el.applyHotelRoomsAllBtn) {
    el.applyHotelRoomsAllBtn.addEventListener("click", () => {
      const targetRooms = getDefaultRooms();
      if (!state.hotels.roomsByKey || typeof state.hotels.roomsByKey !== "object") {
        state.hotels.roomsByKey = {};
      }
      const slots = getHotelNightSlots();
      slots.forEach((slot) => {
        state.hotels.roomsByKey[slot.key] = targetRooms;
      });
      state.hotels.roomsByKey.all = targetRooms;
      saveState();
      renderHotels();
      showToast(`모든 박 차 객실 수가 ${targetRooms}실로 일괄 적용되었습니다.`);
    });
  }

  if (el.hotelNightRoomsSelect) {
    el.hotelNightRoomsSelect.addEventListener("change", (e) => {
      const key = state.hotels.activeNightKey || "1";
      const val = Math.max(1, Math.min(4, Math.round(Number(e.target.value) || 1)));
      if (!state.hotels.roomsByKey || typeof state.hotels.roomsByKey !== "object") {
        state.hotels.roomsByKey = {};
      }
      // 오직 현재 선택된 박(activeNightKey)의 독립 roomCount만 수정
      state.hotels.roomsByKey[key] = val;
      saveState();
      renderHotels();
    });
  }

  el.hotelConceptInput.addEventListener("input", (e) => {
    const key = state.hotels.activeNightKey || "1";
    state.hotels.conceptsByKey[key] = e.target.value;
    el.hotelConceptTagsContainer.querySelectorAll(".concept-tag").forEach((tagBtn) => {
      tagBtn.classList.toggle("is-selected", tagBtn.getAttribute("data-hotel-concept") === e.target.value);
    });
    saveState();
  });

  el.hotelSearchBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      showHint(el.hotelErrorHint, "");
      const slots = getHotelNightSlots();
      const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
      if (!activeSlot) {
        showHint(el.hotelErrorHint, "먼저 상단에서 1박 이상의 출발일과 도착일을 선택해 주세요.");
        openKoreanCalendar("start");
        return;
      }
      const effectiveTarget = getEffectiveHotelTarget(slots, activeSlot);
      const city = (effectiveTarget.area || getLocationForNightKey(activeSlot.key)).trim();
      if (!city) {
        showHint(el.hotelErrorHint, "숙박 도시 또는 지역을 입력해 주세요. (예: 삿포로역·스스키노, 오사카)");
        el.hotelCity.focus();
        return;
      }
      const provider = btn.getAttribute("data-hotel-provider");
      const concept = (state.hotels.conceptsByKey[activeSlot.key] || "").trim();
      const rooms = getRoomsForNightKey(activeSlot.key);
      const url = buildHotelSearchUrl(
        provider,
        city,
        effectiveTarget.checkInDate,
        effectiveTarget.checkOutDate,
        getCurrentAdults(),
        concept,
        rooms
      );
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    });
  });

  el.hotelResultsToggleBtn.addEventListener("click", () => {
    const slots = getHotelNightSlots();
    const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
    const effectiveTarget = activeSlot ? getEffectiveHotelTarget(slots, activeSlot) : null;
    const cacheKey = effectiveTarget?.cacheKey || state.hotels.activeNightKey || "1";
    setHotelResultsCollapsed(cacheKey, !hotelCollapsedByKey[cacheKey]);
  });

  el.aiRecommendHotelsBtn.addEventListener("click", async () => {
    showHint(el.hotelErrorHint, "");
    const slots = getHotelNightSlots();
    const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
    if (!activeSlot) {
      showHint(el.hotelErrorHint, "먼저 상단에서 1박 이상의 출발일과 도착일을 선택해 주세요.");
      openKoreanCalendar("start");
      return;
    }

    const effectiveTarget = getEffectiveHotelTarget(slots, activeSlot);
    const city = (effectiveTarget.area || getLocationForNightKey(activeSlot.key)).trim();
    if (!city) {
      showHint(el.hotelErrorHint, "숙박 도시 또는 지역을 입력해 주세요. (예: 삿포로역·스스키노, 오사카)");
      el.hotelCity.focus();
      return;
    }

    if (window.location.protocol === "file:") {
      showHint(
        el.hotelErrorHint,
        "AI 맞춤 숙소 추천은 로컬 서버가 필요합니다. 폴더 안의 '실행하기.bat'을 실행해 http://localhost:3000 으로 접속해 주세요."
      );
      return;
    }

    const firstNight = effectiveTarget.nights?.[0] || activeSlot.nightNum || 1;
    const lastNight = effectiveTarget.nights?.[effectiveTarget.nights.length - 1] || firstNight;
    const dayKey = String(firstNight);
    const nextDayKey = String(lastNight + 1);
    const daySchedules = Array.isArray(state.schedulesByDay[dayKey]) ? state.schedulesByDay[dayKey] : [];
    const nextDaySchedules = Array.isArray(state.schedulesByDay[nextDayKey]) ? state.schedulesByDay[nextDayKey] : [];

    el.aiRecommendHotelsBtn.disabled = true;
    el.analyzeHotelScreenshotsBtn.disabled = true;
    el.aiRecommendHotelsBtnText.textContent = `${effectiveTarget.label} 실시간 숙소 조회 및 AI 분석 중...`;
    el.hotelRecommendLoading.hidden = false;
    el.hotelResultsWrap.hidden = true;

    try {
      const rooms = getRoomsForNightKey(activeSlot.key);
      const parkingPref = state.hotels.parkingPref || "any";
      const response = await fetch("/api/recommend-hotels", {
        method: "POST",
        headers: buildApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          city,
          area: city,
          checkIn: effectiveTarget.checkInDate,
          checkOut: effectiveTarget.checkOutDate,
          checkInDate: effectiveTarget.checkInDate,
          checkOutDate: effectiveTarget.checkOutDate,
          nightsCount: effectiveTarget.nightsCount,
          nightLabel: effectiveTarget.label,
          isConsecutiveStay: effectiveTarget.isConsecutiveGroup,
          adults: getCurrentAdults(),
          rooms,
          roomCount: rooms,
          concept: (state.hotels.conceptsByKey[activeSlot.key] || "").trim(),
          parking: parkingPref,
          parkingPref,
          daySchedules,
          nextDaySchedules,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "AI 맞춤 숙소 추천에 실패했습니다. 잠시 후 다시 시도해 주세요.");
      }
      if (!Array.isArray(data.recommendations) || data.recommendations.length === 0) {
        throw new Error(
          `선택한 조건("${city}")에 맞는 추천 숙소가 0건입니다. 숙박 지역명·컨셉·주차 조건을 완화해 다시 시도해 주세요.`
        );
      }

      if (!state.hotels.recommendationsByKey || typeof state.hotels.recommendationsByKey !== "object") {
        state.hotels.recommendationsByKey = {};
      }
      const cacheKey = effectiveTarget.cacheKey || activeSlot.key;
      state.hotels.recommendationsByKey[cacheKey] = data;
      hotelCollapsedByKey[cacheKey] = false;
      saveState();
      renderHotelRecommendationsForSlot(activeSlot, effectiveTarget);
    } catch (err) {
      const msg =
        err && err.message === "Failed to fetch"
          ? "로컬 백엔드 서버(http://localhost:3000)에 연결할 수 없습니다. '실행하기.bat'으로 서버를 실행해 주세요."
          : err.message || "숙소 추천 중 오류가 발생했습니다. 조건을 확인한 뒤 다시 시도해 주세요.";
      showHint(el.hotelErrorHint, msg);
      renderHotelRecommendationsForSlot(activeSlot, effectiveTarget);
    } finally {
      el.aiRecommendHotelsBtn.disabled = false;
      el.analyzeHotelScreenshotsBtn.disabled = hotelUploadedScreenshots.length === 0;
      el.aiRecommendHotelsBtnText.textContent = `${effectiveTarget.label} AI 맞춤 숙소 추천받기`;
      el.hotelRecommendLoading.hidden = true;
    }
  });

  el.hotelConfirmForm.addEventListener("submit", (e) => {
    e.preventDefault();
    showHint(el.hotelConfirmHint, "");

    const slots = getHotelNightSlots();
    const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
    if (!activeSlot) return;
    const effectiveTarget = getEffectiveHotelTarget(slots, activeSlot);

    const name = el.hotelManualName.value.trim();
    const rawPrice = el.hotelManualPrice.value.trim();
    const parkingLabel = el.hotelManualParking.value || "주차 확인 필요";

    if (!name) {
      showHint(el.hotelConfirmHint, "숙소명을 입력해 주세요.");
      el.hotelManualName.focus();
      return;
    }

    let parsedPrice = null;
    if (rawPrice !== "") {
      const num = Number(rawPrice);
      if (Number.isNaN(num) || num < 0) {
        showHint(el.hotelConfirmHint, "올바른 총 숙박비(0원 이상)를 입력해 주세요.");
        el.hotelManualPrice.focus();
        return;
      }
      parsedPrice = Math.round(num);
    }

    const prev = state.hotels.confirmedByKey[activeSlot.key] || {};
    const activeRooms = getRoomsForNightKey(activeSlot.key);
    const syncedScheduleCount = applyHotelConfirmation(slots, effectiveTarget, {
      name,
      totalPrice: parsedPrice,
      parkingLabel,
      roomBasis: prev.roomBasis || (activeRooms >= 2 ? `${activeRooms}객실 합계` : ""),
      rating: prev.rating || null,
      reviews: prev.reviews || 0,
      link: prev.link || "",
      rooms: activeRooms,
    });

    if (effectiveTarget.isConsecutiveGroup) {
      showToast(
        `${effectiveTarget.label}에 "${name}"이(가) 일괄 확정·균등 배분되었습니다.${syncedScheduleCount > 0 ? ` (일정 ${syncedScheduleCount}곳 반영)` : ""}`
      );
    } else if (syncedScheduleCount > 0) {
      showToast(`확정 숙소("${name}")가 일정표 ${syncedScheduleCount}곳에 자동 반영되었습니다.`);
    }
  });

  el.editConfirmedHotelBtn.addEventListener("click", () => {
    expandSectionIfCollapsed("hotel");
    isEditingHotel = true;
    showHint(el.hotelConfirmHint, "");
    renderHotels();
    el.hotelManualName.focus();
  });

  el.cancelHotelEditBtn.addEventListener("click", () => {
    isEditingHotel = false;
    showHint(el.hotelConfirmHint, "");
    renderHotels();
  });

  el.clearConfirmedHotelBtn.addEventListener("click", () => {
    const slots = getHotelNightSlots();
    const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
    const effectiveTarget = activeSlot ? getEffectiveHotelTarget(slots, activeSlot) : null;
    const keysToClear = effectiveTarget?.keys || [state.hotels.activeNightKey || "1"];
    keysToClear.forEach((k) => {
      delete state.hotels.confirmedByKey[k];
      const sourceKey = `hotel_${k}`;
      state.expenses = state.expenses.filter((item) => item.source !== sourceKey);
    });
    isEditingHotel = false;
    showHint(el.hotelConfirmHint, "");
    saveState();
    renderHotels();
    renderAiItineraryPanel();
    renderSchedules();
    renderExpenses();
  });

  // 이벤트 핸들러: AI 맞춤 여행 일정 자동 생성
  el.aiItineraryToggleBtn.addEventListener("click", () => {
    const willOpen = el.aiItineraryBody.hidden;
    el.aiItineraryBody.hidden = !willOpen;
    el.aiItineraryToggleBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    el.aiItineraryChevron.textContent = willOpen ? "접기 ▲" : "펼치기 ▼";
  });

  el.aiItineraryCity.addEventListener("input", (e) => {
    state.aiItinerary.city = e.target.value;
    showHint(el.aiItineraryError, "");
    saveState();
  });

  el.aiCompanionSelect.addEventListener("change", (e) => {
    state.aiItinerary.companionType = e.target.value;
    saveState();
  });

  el.aiTransportSelect.addEventListener("change", (e) => {
    state.aiItinerary.transport = e.target.value;
    // 렌터카 선택 시 숙소 주차 조건을 자동으로 '무료 주차 우선'으로 제안 연동
    if (e.target.value === "렌터카" && state.hotels.parkingPref === "any") {
      state.hotels.parkingPref = "free_first";
      renderHotels();
    }
    saveState();
  });

  el.aiLodgingMoveSelect.addEventListener("change", (e) => {
    state.aiItinerary.lodgingMoveStyle = e.target.value;
    saveState();
  });

  el.aiStyleTags.forEach((btn) => {
    btn.addEventListener("click", () => {
      const styleName = btn.getAttribute("data-style");
      const current = new Set(state.aiItinerary.styles || []);
      if (current.has(styleName)) {
        if (current.size > 1) current.delete(styleName);
      } else {
        current.add(styleName);
      }
      state.aiItinerary.styles = Array.from(current);
      saveState();
      renderAiItineraryPanel();
    });
  });

  el.aiExtraRequest.addEventListener("input", (e) => {
    state.aiItinerary.extraRequest = e.target.value;
    saveState();
  });

  el.aiIncludePackingCheckbox.addEventListener("change", (e) => {
    state.aiItinerary.includePacking = Boolean(e.target.checked);
    saveState();
  });

  async function runItineraryGeneration({ reverifyLodging = false } = {}) {
    showHint(el.aiItineraryError, "");

    const start = parseLocalDate(state.startDate);
    const end = parseLocalDate(state.endDate);
    if (!start || !end) {
      showHint(el.aiItineraryError, "먼저 상단에서 출발일과 도착일을 선택해 주세요.");
      openKoreanCalendar("start");
      return;
    }

    const destination = (state.aiItinerary.city || getDefaultBaseCity() || "").trim();
    if (!destination) {
      showHint(el.aiItineraryError, "여행지 도시명을 입력해 주세요. (예: 삿포로, 오사카)");
      if (el.aiItineraryBody.hidden) {
        el.aiItineraryBody.hidden = false;
        el.aiItineraryToggleBtn.setAttribute("aria-expanded", "true");
        el.aiItineraryChevron.textContent = "접기 ▲";
      }
      el.aiItineraryCity.focus();
      return;
    }

    if (window.location.protocol === "file:") {
      showHint(
        el.aiItineraryError,
        "AI 여행 일정 생성은 로컬 서버가 필요합니다. 폴더 안의 '실행하기.bat'을 실행해 http://localhost:3000 으로 접속해 주세요."
      );
      return;
    }

    const totalDays = getTotalDays();
    const totalNights = Math.max(0, totalDays - 1);
    const dayScheduleInfo = [];
    for (let d = 1; d <= totalDays; d += 1) {
      const dObj = addDays(start, d - 1);
      dayScheduleInfo.push({
        day: d,
        date: toIsoDate(dObj),
        weekday: WEEKDAYS_KO[dObj.getDay()],
      });
    }

    const confirmedHotels = [];
    const nightLocations = [];
    if (state.hotels.confirmedByKey?.all?.name) {
      confirmedHotels.push({
        night: "all",
        name: state.hotels.confirmedByKey.all.name,
        area: getLocationForNightKey("all"),
      });
    } else {
      for (let n = 1; n <= totalNights; n += 1) {
        const nKey = String(n);
        const area = getLocationForNightKey(nKey);
        nightLocations.push({ night: n, area });
        const conf = state.hotels.confirmedByKey?.[nKey];
        if (conf && conf.name) {
          confirmedHotels.push({
            night: n,
            name: conf.name,
            area,
          });
        }
      }
    }

    const isDomestic = currentMode === "domestic";
    const confirmedOutbound = isDomestic
      ? (state.domesticTransport.confirmed ? state.domesticTransport.outbound : "")
      : (state.flight.confirmed ? state.flight.outboundTime : "");
    const confirmedInbound = isDomestic
      ? (state.domesticTransport.confirmed ? state.domesticTransport.inbound : "")
      : (state.flight.confirmed ? state.flight.inboundTime : "");

    const existingDaysPayload = reverifyLodging
      ? Array.from({ length: totalDays }, (_, idx) => {
          const dayNum = idx + 1;
          const items = Array.isArray(state.schedulesByDay?.[String(dayNum)])
            ? state.schedulesByDay[String(dayNum)]
            : [];
          return {
            day: dayNum,
            items: items.map((it) => ({
              time: it.time || "",
              place: it.place || "",
              memo: it.memo || "",
            })),
          };
        })
      : [];

    if (reverifyLodging && el.aiItineraryBody.hidden) {
      el.aiItineraryBody.hidden = false;
      el.aiItineraryToggleBtn.setAttribute("aria-expanded", "true");
      el.aiItineraryChevron.textContent = "접기 ▲";
    }

    el.generateItineraryBtn.disabled = true;
    if (el.reverifyLodgingRouteBtn) el.reverifyLodgingRouteBtn.disabled = true;
    el.generateItineraryBtnText.textContent = reverifyLodging
      ? "확정 숙소 기준으로 이동 동선·시간 재검증 중..."
      : "실시간 영업 검증 및 AI 일정 생성 중...";
    el.itineraryLoadingBox.hidden = false;

    try {
      const response = await fetch("/api/generate-itinerary", {
        method: "POST",
        headers: buildApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          travelMode: currentMode,
          destination,
          startDate: state.startDate,
          endDate: state.endDate,
          dayScheduleInfo,
          adults: getCurrentAdults(),
          outboundTime: confirmedOutbound,
          inboundTime: confirmedInbound,
          styles: state.aiItinerary.styles || [],
          companionType: state.aiItinerary.companionType || "혼자 여행",
          transport:
            isDomestic && state.domesticTransport.tab === "car"
              ? "자차 / 렌터카"
              : (state.aiItinerary.transport || "대중교통·도보"),
          lodgingMoveStyle: state.aiItinerary.lodgingMoveStyle || "auto",
          confirmedHotels,
          nightLocations,
          hasConfirmedRental: Boolean(state.rentalCar?.confirmed),
          extraRequest: (state.aiItinerary.extraRequest || "").trim(),
          reverifyConfirmedLodging: Boolean(reverifyLodging),
          existingDays: existingDaysPayload,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "AI 여행 일정 생성에 실패했습니다.");
      }

      if (!reverifyLodging) {
        const hasExistingSchedules = Object.values(state.schedulesByDay || {}).some(
          (arr) => Array.isArray(arr) && arr.length > 0
        );
        if (hasExistingSchedules) {
          const confirmOverwrite = window.confirm("기존 일정을 지우고 AI 추천 일정으로 새로 채울까요?");
          if (!confirmOverwrite) return;
        }
      }

      if (!state.title.trim() && data.recommendedTitle) {
        state.title = data.recommendedTitle;
      }

      // 미확정 박에 AI 추천 숙박 지역 자동 채우기 (확정된 박은 유지)
      if (Array.isArray(data.recommendedLodgingByNight) && !state.hotels.confirmedByKey?.all?.name) {
        data.recommendedLodgingByNight.forEach((lodging) => {
          const nKey = String(lodging.night);
          const isAlreadyConfirmed = Boolean(state.hotels.confirmedByKey?.[nKey]?.name);
          if (!isAlreadyConfirmed && lodging.area) {
            state.hotels.locationsByKey[nKey] = lodging.area;
            if (lodging.reason) {
              state.hotels.recommendedReasonsByKey[nKey] = lodging.reason;
            }
          }
        });
      }

      const nextSchedules = {};
      (data.days || []).forEach((dayObj) => {
        const key = String(dayObj.day);
        nextSchedules[key] = (dayObj.items || []).map((item) => {
          const restOpts = Array.isArray(item.restaurantOptions) ? item.restaurantOptions : [];
          return {
            id: generateId(),
            time: item.time || "",
            place: item.place,
            memo: item.memo || "",
            hoursInfo: item.hoursInfo || "",
            visitStatus: item.visitStatus || "방문 가능",
            paymentType: item.paymentType || "card_ok",
            estimatedCashPerPersonKRW: Number(item.estimatedCashPerPersonKRW) || 0,
            estimatedAdmissionPerPersonKRW: Number(item.estimatedAdmissionPerPersonKRW) || 0,
            admissionFacilityName: String(item.admissionFacilityName || "").trim(),
            admissionNote: String(item.admissionNote || "").trim(),
            transitFromPrev: String(item.transitFromPrev || "").trim(),
            lat: typeof item.lat === "number" ? item.lat : null,
            lng: typeof item.lng === "number" ? item.lng : null,
            restaurantOptions: restOpts,
            selectedRestaurantRank: restOpts.length > 0 ? (restOpts[0].rank || 1) : null,
            city: destination,
            areaCity: String(item.areaCity || "").trim(),
          };
        });
      });
      state.schedulesByDay = nextSchedules;
      syncAllConfirmedHotelsToSchedules();
      if (!state.aiItinerary || typeof state.aiItinerary !== "object") {
        state.aiItinerary = defaultAiItineraryState();
      }
      state.aiItinerary.usedModel = formatUsedModelLabel(data);
      if (!reverifyLodging) {
        state.activeDay = 1;
      }
      syncAllMealExpensesFromItinerary({ replaceExistingMealExpenses: true });
      syncAllAdmissionExpensesFromItinerary({ replaceExistingAdmissionExpenses: true });

      if (!reverifyLodging && el.aiIncludePackingCheckbox.checked && Array.isArray(data.packingList) && data.packingList.length > 0) {
        data.packingList.forEach((itemText) => {
          addChecklistItem(itemText, { allowAlert: false });
        });
      }

      saveState();
      renderAll();

      // 생성 완료 후 패널을 깔끔하게 접어 일정이 바로 보이도록 처리
      el.aiItineraryBody.hidden = true;
      el.aiItineraryToggleBtn.setAttribute("aria-expanded", "false");
      el.aiItineraryChevron.textContent = "펼치기 ▼";
      if (reverifyLodging) {
        showToast("확정된 숙소 실제 위치 기준으로 이동 시간과 동선이 재검증되었습니다!");
      }
    } catch (err) {
      const msg =
        err && err.message === "Failed to fetch"
          ? "로컬 백엔드 서버(http://localhost:3000)에 연결할 수 없습니다. '실행하기.bat'으로 서버를 실행해 주세요."
          : err.message || "AI 일정 생성 중 오류가 발생했습니다.";
      showHint(el.aiItineraryError, msg);
    } finally {
      el.generateItineraryBtn.disabled = false;
      if (el.reverifyLodgingRouteBtn) el.reverifyLodgingRouteBtn.disabled = false;
      el.generateItineraryBtnText.textContent = "AI 여행 플랜 생성하기";
      el.itineraryLoadingBox.hidden = true;
    }
  }

  el.generateItineraryBtn.addEventListener("click", () => {
    runItineraryGeneration({ reverifyLodging: false });
  });

  if (el.reverifyLodgingRouteBtn) {
    el.reverifyLodgingRouteBtn.addEventListener("click", () => {
      runItineraryGeneration({ reverifyLodging: true });
    });
  }

  // ==========================================================
  // 국내여행 전용: 이동수단 조회·확정 및 시간표 스크린샷 비교
  // ==========================================================
  function syncDomesticTransportExpense() {
    const dom = state.domesticTransport;
    if (dom.price === null || dom.price === undefined || Number.isNaN(Number(dom.price))) return;
    const label = dom.title.trim() ? `교통 (${dom.title.trim()})` : "교통비";
    const existing = state.expenses.find((item) => item.source === "domestic_transport");
    if (existing) {
      existing.category = "교통·항공";
      existing.title = label;
      existing.amount = Math.round(Number(dom.price));
    } else {
      state.expenses.push({
        id: generateId(),
        category: "교통·항공",
        title: label,
        amount: Math.round(Number(dom.price)),
        source: "domestic_transport",
      });
    }
  }

  el.domTransportTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-dom-tab") || "car";
      state.domesticTransport.tab = tab;
      if (tab === "car") {
        state.hotels.parkingPref = "free_first";
        state.aiItinerary.transport = "렌터카";
      }
      showHint(el.domTransportSearchHint, "");
      saveState();
      renderDomesticTransport();
      renderHotels();
      renderAiItineraryPanel();
    });
  });

  el.domCarSubBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const subMode = btn.getAttribute("data-dom-car-mode") === "rental" ? "rental" : "own";
      state.domesticTransport.carSubMode = subMode;
      if (subMode === "rental") {
        state.rentalCar.expanded = true;
      }
      saveState();
      renderDomesticTransport();
    });
  });

  function bindDomesticRouteInput(inputEl, propName, syncCity = false) {
    inputEl.addEventListener("input", (e) => {
      state.domesticTransport[propName] = e.target.value;
      if (syncCity) {
        const cleanCity = e.target.value.replace(/(고속|시외)?터미널$|역$/, "").trim();
        if (cleanCity && (!state.aiItinerary.city || state.aiItinerary.city === lastAutoCity)) {
          state.aiItinerary.city = cleanCity;
        }
        if (cleanCity && (!state.hotels.city || state.hotels.city === lastAutoCity)) {
          state.hotels.city = cleanCity;
        }
        if (cleanCity) lastAutoCity = cleanCity;
      }
      saveState();
      if (syncCity) {
        renderHotels();
        renderAiItineraryPanel();
      }
    });
  }

  bindDomesticRouteInput(el.domCarOrigin, "carOrigin");
  bindDomesticRouteInput(el.domCarDest, "carDest", true);
  bindDomesticRouteInput(el.domTrainOrigin, "trainOrigin");
  bindDomesticRouteInput(el.domTrainDest, "trainDest", true);
  bindDomesticRouteInput(el.domBusOrigin, "busOrigin");
  bindDomesticRouteInput(el.domBusDest, "busDest", true);
  bindDomesticRouteInput(el.domFlightOrigin, "flightOrigin");
  bindDomesticRouteInput(el.domFlightDest, "flightDest", true);

  el.domFlightSearchBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      showHint(el.domTransportSearchHint, "");
      const start = parseLocalDate(state.startDate);
      const end = parseLocalDate(state.endDate);
      if (!start || !end) {
        showHint(el.domTransportSearchHint, "먼저 상단에서 출발일과 도착일을 선택해 주세요.");
        openKoreanCalendar(!start ? "start" : "end");
        return;
      }
      const depCode = resolveDomesticAirportCode(state.domesticTransport.flightOrigin);
      const arrCode = resolveDomesticAirportCode(state.domesticTransport.flightDest);
      if (!depCode || !arrCode) {
        showHint(el.domTransportSearchHint, "국내 출발·도착 공항의 3자리 코드를 선택하거나 입력해 주세요. (예: GMP, CJU)");
        return;
      }
      const provider = btn.getAttribute("data-dom-flight-provider");
      const url = buildFlightSearchUrl(provider, depCode, arrCode, state.startDate, state.endDate, getCurrentAdults());
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    });
  });

  function renderDomScreenshotThumbs() {
    const count = domUploadedScreenshots.length;
    el.domScreenshotCountText.textContent = `${count} / ${MAX_SCREENSHOTS}장`;
    el.clearDomScreenshotsBtn.hidden = count === 0;
    el.analyzeDomScreenshotsBtn.disabled = count === 0;
    el.domScreenshotThumbGrid.hidden = count === 0;
    el.domScreenshotThumbGrid.innerHTML = "";

    domUploadedScreenshots.forEach((shot, idx) => {
      const li = document.createElement("li");
      li.className = "screenshot-thumb-item";

      const img = document.createElement("img");
      img.className = "screenshot-thumb-img";
      img.src = shot.dataUrl;
      img.alt = shot.name || `시간표 스크린샷 ${idx + 1}`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "screenshot-thumb-remove";
      removeBtn.setAttribute("aria-label", `시간표 스크린샷 ${idx + 1} 삭제`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        domUploadedScreenshots = domUploadedScreenshots.filter((s) => s.id !== shot.id);
        renderDomScreenshotThumbs();
      });

      li.appendChild(img);
      li.appendChild(removeBtn);
      el.domScreenshotThumbGrid.appendChild(li);
    });
  }

  async function addDomScreenshotFiles(fileList) {
    showHint(el.domAiErrorHint, "");
    const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (files.length === 0) return;
    const remaining = MAX_SCREENSHOTS - domUploadedScreenshots.length;
    if (remaining <= 0) {
      showHint(el.domAiErrorHint, `스크린샷은 최대 ${MAX_SCREENSHOTS}장까지 첨부할 수 있습니다.`);
      return;
    }
    for (const file of files.slice(0, remaining)) {
      try {
        const processed = await readFileAsOptimizedBase64(file);
        domUploadedScreenshots.push({
          id: generateId(),
          name: file.name || "클립보드 이미지",
          mimeType: processed.mimeType,
          dataUrl: processed.dataUrl,
          base64: processed.base64,
        });
      } catch {
        showHint(el.domAiErrorHint, "일부 이미지를 읽는 중 오류가 발생했습니다.");
      }
    }
    renderDomScreenshotThumbs();
  }

  el.selectDomScreenshotBtn.addEventListener("click", () => el.domScreenshotFileInput.click());
  el.domScreenshotFileInput.addEventListener("change", (e) => {
    if (e.target.files?.length) addDomScreenshotFiles(e.target.files);
    e.target.value = "";
  });
  ["dragenter", "dragover"].forEach((evt) => {
    el.domScreenshotDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.domScreenshotDropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    el.domScreenshotDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.domScreenshotDropzone.classList.remove("is-dragover");
    });
  });
  el.domScreenshotDropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) addDomScreenshotFiles(e.dataTransfer.files);
  });
  el.clearDomScreenshotsBtn.addEventListener("click", () => {
    domUploadedScreenshots = [];
    renderDomScreenshotThumbs();
  });

  function setDomAiResultsCollapsed(collapsed) {
    isDomAiResultsCollapsed = Boolean(collapsed);
    el.domAiRecommendList.hidden = isDomAiResultsCollapsed;
    el.domAiResultsWrap.classList.toggle("is-collapsed", isDomAiResultsCollapsed);
    el.domAiResultsToggleBtn.textContent = isDomAiResultsCollapsed ? "추천 목록 펼치기 ▼" : "목록 접기 ▲";
    el.domAiResultsToggleBtn.setAttribute("aria-expanded", isDomAiResultsCollapsed ? "false" : "true");
  }
  el.domAiResultsToggleBtn.addEventListener("click", () => setDomAiResultsCollapsed(!isDomAiResultsCollapsed));

  function renderDomAiRecommendations(data, { preserveCollapsed = false } = {}) {
    const list = Array.isArray(data?.recommendations) ? data.recommendations : [];
    const adults = Math.max(1, Math.min(8, Number(data?.adults || getCurrentAdults()) || 1));
    if (list.length === 0) {
      el.domAiResultsWrap.hidden = true;
      if (el.domFlightUsedModelBadge) el.domFlightUsedModelBadge.hidden = true;
      el.domAiRecommendList.innerHTML = "";
      return;
    }

    el.domAiResultsSummary.textContent = data.summary || "시간·가격·출근 일정을 종합 분석한 결과입니다.";
    el.domAiResultsMeta.textContent = `성인 ${adults}명 · TOP ${list.length}`;
    if (el.domFlightUsedModelBadge) {
      const modelLabel = formatUsedModelLabel(data);
      if (modelLabel) {
        el.domFlightUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
        el.domFlightUsedModelBadge.hidden = false;
      } else {
        el.domFlightUsedModelBadge.textContent = "";
        el.domFlightUsedModelBadge.hidden = true;
      }
    }
    el.domAiRecommendList.innerHTML = "";

    list.forEach((rec) => {
      const li = document.createElement("li");
      li.className = "ai-flight-card" + (rec.rank === 1 ? " is-top-rank" : "");

      const topDiv = document.createElement("div");
      topDiv.className = "ai-flight-top";
      const badgesDiv = document.createElement("div");
      badgesDiv.className = "ai-flight-badges";

      const rankBadge = document.createElement("span");
      rankBadge.className = "rank-badge" + (rec.rank === 1 ? " is-rank-1" : "");
      rankBadge.textContent = `${rec.rank}위`;
      const scoreBadge = document.createElement("span");
      scoreBadge.className = "score-badge";
      scoreBadge.textContent = `가성비 ${rec.score}점`;
      const nameStrong = document.createElement("strong");
      nameStrong.className = "ai-flight-airline";
      nameStrong.textContent = rec.airline;
      badgesDiv.append(rankBadge, scoreBadge, nameStrong);

      const priceWrap = document.createElement("div");
      priceWrap.className = "ai-flight-price-wrap";
      const priceStrong = document.createElement("strong");
      priceStrong.className = "ai-flight-price";
      if (rec.priceKrw) {
        priceStrong.textContent = adults >= 2 ? `${adults}명 총 ${formatCurrency(rec.priceKrw)}` : formatCurrency(rec.priceKrw);
        priceWrap.appendChild(priceStrong);
        if (adults >= 2) {
          const sub = document.createElement("span");
          sub.className = "ai-flight-price-sub";
          sub.textContent = `1인 약 ${formatCurrency(rec.perPersonPrice || Math.round(rec.priceKrw / adults))}`;
          priceWrap.appendChild(sub);
        }
      } else {
        priceStrong.textContent = "요금 미정";
        priceWrap.appendChild(priceStrong);
      }
      topDiv.append(badgesDiv, priceWrap);

      const scheduleGrid = document.createElement("div");
      scheduleGrid.className = "ai-flight-schedule-grid";
      [
        { label: "가는 편", value: rec.outboundTime || "-" },
        { label: "오는 편", value: rec.inboundTime || "-" },
        { label: "소요 시간", value: rec.durationText || "-" },
      ].forEach(({ label, value }) => {
        const cell = document.createElement("div");
        cell.className = "ai-schedule-cell";
        const lEl = document.createElement("span");
        lEl.className = "ai-schedule-label";
        lEl.textContent = label;
        const vEl = document.createElement("span");
        vEl.className = "ai-schedule-value";
        vEl.textContent = value;
        cell.append(lEl, vEl);
        scheduleGrid.appendChild(cell);
      });

      const bottomDiv = document.createElement("div");
      bottomDiv.className = "ai-flight-bottom";
      const reasonP = document.createElement("p");
      reasonP.className = "ai-flight-reason";
      reasonP.textContent = rec.reason || "";
      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "btn-select-ai-flight";
      selectBtn.textContent = "이 편 선택";
      selectBtn.addEventListener("click", () => {
        state.domesticTransport.confirmed = true;
        state.domesticTransport.confirmedTab = state.domesticTransport.tab;
        state.domesticTransport.title = rec.airline || "";
        state.domesticTransport.outbound = rec.outboundTime || "";
        state.domesticTransport.inbound = rec.inboundTime || "";
        state.domesticTransport.price = rec.priceKrw ? Math.round(Number(rec.priceKrw)) : null;
        isEditingDomTransport = false;
        if (state.domesticTransport.price !== null) syncDomesticTransportExpense();
        setDomAiResultsCollapsed(true);
        saveState();
        renderDomesticTransport();
        renderExpenses();
      });
      bottomDiv.append(reasonP, selectBtn);

      li.append(topDiv, scheduleGrid, bottomDiv);
      el.domAiRecommendList.appendChild(li);
    });

    const collapsedState = preserveCollapsed ? Boolean(state.domesticTransport?.confirmed) : false;
    setDomAiResultsCollapsed(collapsedState);
    el.domAiResultsWrap.hidden = false;
  }

  el.analyzeDomScreenshotsBtn.addEventListener("click", async () => {
    showHint(el.domAiErrorHint, "");
    if (domUploadedScreenshots.length === 0) return;
    if (window.location.protocol === "file:") {
      showHint(el.domAiErrorHint, "'실행하기.bat'으로 로컬 서버(http://localhost:3000)를 실행해 주세요.");
      return;
    }

    el.analyzeDomScreenshotsBtn.disabled = true;
    el.analyzeDomScreenshotsBtnText.textContent = "시간표 스크린샷 AI 분석 중...";
    el.domAiLoadingBox.hidden = false;
    el.domAiResultsWrap.hidden = true;

    try {
      const tripContext = collectTripContextForAI();
      const response = await fetch("/api/analyze-flight-screenshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images: domUploadedScreenshots.map((s) => ({ mimeType: s.mimeType, data: s.base64 })),
          departureCode: resolveDomesticAirportCode(state.domesticTransport.flightOrigin),
          arrivalCode: resolveDomesticAirportCode(state.domesticTransport.flightDest),
          startDate: state.startDate,
          endDate: state.endDate,
          adults: getCurrentAdults(),
          nextDayWorkday: Boolean(state.nextDayWorkday),
          ...tripContext,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "시간표 스크린샷 분석에 실패했습니다.");

      state.domesticTransport.aiResult = data;
      saveState();
      renderDomAiRecommendations(data);
    } catch (err) {
      showHint(el.domAiErrorHint, err.message || "시간표 스크린샷 분석 중 오류가 발생했습니다.");
    } finally {
      el.analyzeDomScreenshotsBtn.disabled = domUploadedScreenshots.length === 0;
      el.analyzeDomScreenshotsBtnText.textContent = "올린 시간표 스크린샷으로 AI 가성비 분석하기";
      el.domAiLoadingBox.hidden = true;
    }
  });

  el.domTransportConfirmForm.addEventListener("submit", (e) => {
    e.preventDefault();
    showHint(el.domConfirmHint, "");
    const title = el.domConfirmTitle.value.trim();
    const outbound = el.domConfirmOutbound.value.trim();
    const inbound = el.domConfirmInbound.value.trim();
    const rawPrice = el.domConfirmPrice.value.trim();

    if (!title && !outbound && !inbound && rawPrice === "") {
      showHint(el.domConfirmHint, "이동 수단, 소요시간 또는 금액 중 하나 이상 입력해 주세요.");
      el.domConfirmTitle.focus();
      return;
    }

    let parsedPrice = null;
    if (rawPrice !== "") {
      const num = Number(rawPrice);
      if (Number.isNaN(num) || num < 0) {
        showHint(el.domConfirmHint, "올바른 금액(0원 이상)을 입력해 주세요.");
        el.domConfirmPrice.focus();
        return;
      }
      parsedPrice = Math.round(num);
    }

    state.domesticTransport.confirmed = true;
    state.domesticTransport.confirmedTab = state.domesticTransport.tab;
    state.domesticTransport.title = title;
    state.domesticTransport.outbound = outbound;
    state.domesticTransport.inbound = inbound;
    state.domesticTransport.price = parsedPrice;
    isEditingDomTransport = false;

    if (parsedPrice !== null) syncDomesticTransportExpense();
    saveState();
    renderDomesticTransport();
    renderExpenses();
  });

  el.editConfirmedDomBtn.addEventListener("click", () => {
    expandSectionIfCollapsed("domTransport");
    isEditingDomTransport = true;
    renderDomesticTransport();
    el.domConfirmTitle.focus();
  });
  el.cancelDomEditBtn.addEventListener("click", () => {
    isEditingDomTransport = false;
    renderDomesticTransport();
  });
  el.clearConfirmedDomBtn.addEventListener("click", () => {
    state.domesticTransport.confirmed = false;
    state.expenses = state.expenses.filter((item) => item.source !== "domestic_transport");
    isEditingDomTransport = false;
    saveState();
    renderDomesticTransport();
    renderExpenses();
  });

  // ==========================================================
  // 숙소 스크린샷 AI 비교 (/api/analyze-hotel-screenshots)
  // ==========================================================
  function renderHotelScreenshotThumbs() {
    const count = hotelUploadedScreenshots.length;
    el.hotelScreenshotCountText.textContent = `${count} / ${MAX_SCREENSHOTS}장`;
    el.clearHotelScreenshotsBtn.hidden = count === 0;
    el.analyzeHotelScreenshotsBtn.disabled = count === 0;
    el.hotelScreenshotThumbGrid.hidden = count === 0;
    el.hotelScreenshotThumbGrid.innerHTML = "";

    hotelUploadedScreenshots.forEach((shot, idx) => {
      const li = document.createElement("li");
      li.className = "screenshot-thumb-item";

      const img = document.createElement("img");
      img.className = "screenshot-thumb-img";
      img.src = shot.dataUrl;
      img.alt = shot.name || `숙소 스크린샷 ${idx + 1}`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "screenshot-thumb-remove";
      removeBtn.setAttribute("aria-label", `숙소 스크린샷 ${idx + 1} 삭제`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        hotelUploadedScreenshots = hotelUploadedScreenshots.filter((s) => s.id !== shot.id);
        renderHotelScreenshotThumbs();
      });

      li.appendChild(img);
      li.appendChild(removeBtn);
      el.hotelScreenshotThumbGrid.appendChild(li);
    });
  }

  async function addHotelScreenshotFiles(fileList) {
    showHint(el.hotelErrorHint, "");
    const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (files.length === 0) return;
    const remaining = MAX_SCREENSHOTS - hotelUploadedScreenshots.length;
    if (remaining <= 0) {
      showHint(el.hotelErrorHint, `숙소 스크린샷은 최대 ${MAX_SCREENSHOTS}장까지 첨부할 수 있습니다.`);
      return;
    }
    for (const file of files.slice(0, remaining)) {
      try {
        const processed = await readFileAsOptimizedBase64(file);
        hotelUploadedScreenshots.push({
          id: generateId(),
          name: file.name || "클립보드 이미지",
          mimeType: processed.mimeType,
          dataUrl: processed.dataUrl,
          base64: processed.base64,
        });
      } catch {
        showHint(el.hotelErrorHint, "일부 숙소 이미지를 읽는 중 오류가 발생했습니다.");
      }
    }
    renderHotelScreenshotThumbs();
  }

  el.selectHotelScreenshotBtn.addEventListener("click", () => el.hotelScreenshotFileInput.click());
  el.hotelScreenshotFileInput.addEventListener("change", (e) => {
    if (e.target.files?.length) addHotelScreenshotFiles(e.target.files);
    e.target.value = "";
  });
  ["dragenter", "dragover"].forEach((evt) => {
    el.hotelScreenshotDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.hotelScreenshotDropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    el.hotelScreenshotDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.hotelScreenshotDropzone.classList.remove("is-dragover");
    });
  });
  el.hotelScreenshotDropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) addHotelScreenshotFiles(e.dataTransfer.files);
  });
  el.clearHotelScreenshotsBtn.addEventListener("click", () => {
    hotelUploadedScreenshots = [];
    renderHotelScreenshotThumbs();
  });

  el.analyzeHotelScreenshotsBtn.addEventListener("click", async () => {
    showHint(el.hotelErrorHint, "");
    if (hotelUploadedScreenshots.length === 0) return;
    if (window.location.protocol === "file:") {
      showHint(el.hotelErrorHint, "'실행하기.bat'으로 로컬 서버(http://localhost:3000)를 실행해 주세요.");
      return;
    }

    const slots = getHotelNightSlots();
    const activeSlot = slots.find((s) => s.key === state.hotels.activeNightKey) || slots[0];
    if (!activeSlot) {
      showHint(el.hotelErrorHint, "먼저 상단에서 1박 이상의 출발일과 도착일을 선택해 주세요.");
      openKoreanCalendar("start");
      return;
    }

    const effectiveTarget = getEffectiveHotelTarget(slots, activeSlot);
    const firstNight = effectiveTarget.nights?.[0] || activeSlot.nightNum || 1;
    const lastNight = effectiveTarget.nights?.[effectiveTarget.nights.length - 1] || firstNight;
    const dayKey = String(firstNight);
    const nextDayKey = String(lastNight + 1);
    const daySchedules = Array.isArray(state.schedulesByDay[dayKey]) ? state.schedulesByDay[dayKey] : [];
    const nextDaySchedules = Array.isArray(state.schedulesByDay[nextDayKey]) ? state.schedulesByDay[nextDayKey] : [];

    el.aiRecommendHotelsBtn.disabled = true;
    el.analyzeHotelScreenshotsBtn.disabled = true;
    el.analyzeHotelScreenshotsBtnText.textContent = "숙소 스크린샷 AI 가성비 분석 중...";
    el.hotelRecommendLoading.hidden = false;
    el.hotelResultsWrap.hidden = true;

    try {
      const rooms = getRoomsForNightKey(activeSlot.key);
      const parkingPref = state.hotels.parkingPref || "any";
      const cityVal = (effectiveTarget.area || getLocationForNightKey(activeSlot.key)).trim();
      const response = await fetch("/api/analyze-hotel-screenshots", {
        method: "POST",
        headers: buildApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          images: hotelUploadedScreenshots.map((s) => ({ mimeType: s.mimeType, data: s.base64 })),
          travelMode: currentMode,
          city: cityVal,
          area: cityVal,
          checkIn: effectiveTarget.checkInDate,
          checkOut: effectiveTarget.checkOutDate,
          checkInDate: effectiveTarget.checkInDate,
          checkOutDate: effectiveTarget.checkOutDate,
          nightsCount: effectiveTarget.nightsCount,
          nightLabel: effectiveTarget.label,
          isConsecutiveStay: effectiveTarget.isConsecutiveGroup,
          adults: getCurrentAdults(),
          rooms,
          roomCount: rooms,
          concept: (state.hotels.conceptsByKey[activeSlot.key] || "").trim(),
          parking: parkingPref,
          parkingPref,
          daySchedules,
          nextDaySchedules,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "숙소 스크린샷 분석에 실패했습니다.");
      }
      if (!Array.isArray(data.recommendations) || data.recommendations.length === 0) {
        throw new Error("스크린샷에서 숙소 추천 결과를 추출하지 못했습니다. 선명한 캡처로 다시 시도해 주세요.");
      }

      if (!state.hotels.recommendationsByKey || typeof state.hotels.recommendationsByKey !== "object") {
        state.hotels.recommendationsByKey = {};
      }
      const cacheKey = effectiveTarget.cacheKey || activeSlot.key;
      state.hotels.recommendationsByKey[cacheKey] = data;
      hotelCollapsedByKey[cacheKey] = false;
      saveState();
      renderHotelRecommendationsForSlot(activeSlot, effectiveTarget);
    } catch (err) {
      showHint(el.hotelErrorHint, err.message || "숙소 스크린샷 분석 중 오류가 발생했습니다.");
      renderHotelRecommendationsForSlot(activeSlot, effectiveTarget);
    } finally {
      el.aiRecommendHotelsBtn.disabled = false;
      el.analyzeHotelScreenshotsBtn.disabled = hotelUploadedScreenshots.length === 0;
      el.analyzeHotelScreenshotsBtnText.textContent = "올린 숙소 스크린샷으로 AI 가성비 분석하기";
      el.hotelRecommendLoading.hidden = true;
    }
  });

  // ==========================================================
  // 모드 전환 & 다중 여행 일정 보관함
  // ==========================================================
  function switchTripMode(nextMode) {
    const safeNext = nextMode === "domestic" ? "domestic" : "overseas";
    if (safeNext === currentMode) return;

    saveState();
    currentMode = safeNext;
    try {
      localStorage.setItem(ACTIVE_MODE_KEY, currentMode);
    } catch {
      // ignore
    }

    state = loadState(currentMode);
    resetTransientUiState();
    renderAll();
  }

  el.modeOverseasBtn.addEventListener("click", () => switchTripMode("overseas"));
  el.modeDomesticBtn.addEventListener("click", () => switchTripMode("domestic"));

  function suggestDefaultTripName() {
    if (state.title && state.title.trim()) return state.title.trim();
    const dest = (state.aiItinerary.city || getDefaultBaseCity() || (currentMode === "domestic" ? "국내 여행" : "해외 여행")).trim();
    if (state.startDate && state.endDate) {
      return `${dest} 일정 (${state.startDate}~${state.endDate})`;
    }
    return `${dest} 일정`;
  }

  function openSaveTripModal(mode, targetId = null) {
    saveTripModalContext = { mode, targetId };
    showHint(el.saveTripErrorHint, "");

    if (mode === "rename" && targetId) {
      const target = archiveTrips.find((t) => t.id === targetId);
      if (!target) return;
      el.saveTripModalTitle.textContent = "보관함 일정 이름 변경";
      el.saveTripNameInput.value = target.name || "";
      el.saveTripModeHint.hidden = true;
      el.saveAsCopyBtn.hidden = true;
      el.confirmSaveTripBtn.textContent = "이름 변경";
    } else if (mode === "update" && state.currentSavedTripId) {
      el.saveTripModalTitle.textContent = "현재 일정 저장";
      el.saveTripNameInput.value = state.currentSavedTripName || suggestDefaultTripName();
      el.saveTripModeHint.textContent = "기존 보관함 일정에 덮어쓰기하거나, 새 이름으로 복제 저장할 수 있습니다.";
      el.saveTripModeHint.hidden = false;
      el.saveAsCopyBtn.hidden = false;
      el.confirmSaveTripBtn.textContent = "기존 일정에 덮어쓰기";
    } else {
      el.saveTripModalTitle.textContent = "내 여행 보관함에 저장";
      el.saveTripNameInput.value = suggestDefaultTripName();
      el.saveTripModeHint.textContent = `현재 ${currentMode === "domestic" ? "🚗 국내여행" : "✈️ 해외여행"} 모드의 전체 일정·숙소·경비·시각화 이미지가 저장됩니다.`;
      el.saveTripModeHint.hidden = false;
      el.saveAsCopyBtn.hidden = true;
      el.confirmSaveTripBtn.textContent = "저장하기";
    }

    el.saveTripModal.hidden = false;
    el.saveTripNameInput.focus();
    el.saveTripNameInput.select();
  }

  function closeSaveTripModal() {
    el.saveTripModal.hidden = true;
    showHint(el.saveTripErrorHint, "");
  }

  function persistCurrentTripToArchive(name, asNewCopy = false) {
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      showHint(el.saveTripErrorHint, "저장할 일정 이름을 입력해 주세요.");
      el.saveTripNameInput.focus();
      return false;
    }

    const nowIso = new Date().toISOString();
    if (!asNewCopy && state.currentSavedTripId) {
      const idx = archiveTrips.findIndex((t) => t.id === state.currentSavedTripId);
      if (idx >= 0) {
        state.currentSavedTripName = cleanName;
        archiveTrips[idx] = {
          ...archiveTrips[idx],
          name: cleanName,
          mode: currentMode,
          updatedAt: nowIso,
          snapshot: cloneTripSnapshot(state),
        };
        saveArchiveTrips();
        saveState();
        renderModeAndArchiveHeader();
        return true;
      }
    }

    const newId = generateId();
    state.currentSavedTripId = newId;
    state.currentSavedTripName = cleanName;
    const entry = {
      id: newId,
      name: cleanName,
      mode: currentMode,
      updatedAt: nowIso,
      snapshot: cloneTripSnapshot(state),
    };
    archiveTrips.unshift(entry);
    saveArchiveTrips();
    saveState();
    renderModeAndArchiveHeader();
    return true;
  }

  el.saveTripToArchiveBtn.addEventListener("click", () => {
    if (state.currentSavedTripId) {
      openSaveTripModal("update", state.currentSavedTripId);
    } else {
      openSaveTripModal("create");
    }
  });

  el.saveTripForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const inputName = el.saveTripNameInput.value.trim();
    if (!inputName) {
      showHint(el.saveTripErrorHint, "일정 이름을 입력해 주세요.");
      el.saveTripNameInput.focus();
      return;
    }

    if (saveTripModalContext.mode === "rename" && saveTripModalContext.targetId) {
      const idx = archiveTrips.findIndex((t) => t.id === saveTripModalContext.targetId);
      if (idx >= 0) {
        archiveTrips[idx].name = inputName;
        archiveTrips[idx].updatedAt = new Date().toISOString();
        if (state.currentSavedTripId === archiveTrips[idx].id) {
          state.currentSavedTripName = inputName;
          saveState();
        }
        saveArchiveTrips();
        renderModeAndArchiveHeader();
        if (!el.archiveModal.hidden) renderArchiveList();
      }
      closeSaveTripModal();
      return;
    }

    if (persistCurrentTripToArchive(inputName, false)) {
      closeSaveTripModal();
      if (!el.archiveModal.hidden) renderArchiveList();
    }
  });

  el.saveAsCopyBtn.addEventListener("click", () => {
    const inputName = el.saveTripNameInput.value.trim();
    if (persistCurrentTripToArchive(inputName, true)) {
      closeSaveTripModal();
      if (!el.archiveModal.hidden) renderArchiveList();
    }
  });

  el.closeSaveTripModalBtn.addEventListener("click", closeSaveTripModal);
  el.cancelSaveTripBtn.addEventListener("click", closeSaveTripModal);
  el.saveTripModal.addEventListener("click", (e) => {
    if (e.target === el.saveTripModal) closeSaveTripModal();
  });

  el.startNewTripBtn.addEventListener("click", () => {
    const ok = window.confirm("현재 편집 중인 일정은 보관함에 저장되어 있습니다. 새 빈 여행을 시작할까요?");
    if (!ok) return;
    saveState();
    state = defaultState(currentMode);
    resetTransientUiState();
    saveState();
    renderAll();
  });

  function renderArchiveList() {
    el.archiveFilterBtns.forEach((btn) => {
      const isSelected = btn.getAttribute("data-archive-filter") === activeArchiveFilter;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    });

    const filtered = archiveTrips.filter((t) => {
      if (activeArchiveFilter === "all") return true;
      return (t.mode || "overseas") === activeArchiveFilter;
    });

    el.archiveList.innerHTML = "";
    if (filtered.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent =
        archiveTrips.length === 0
          ? "저장된 여행 일정이 없습니다. 상단 '💾 현재 일정 저장'으로 일정을 보관해 보세요."
          : "선택한 분류에 저장된 여행 일정이 없습니다.";
      el.archiveList.appendChild(empty);
      return;
    }

    filtered.forEach((trip) => {
      const snap = trip.snapshot || {};
      const tripMode = trip.mode === "domestic" ? "domestic" : "overseas";
      const isCurrent = state.currentSavedTripId === trip.id;

      const li = document.createElement("li");
      li.className = "archive-card" + (isCurrent ? " is-current" : "");

      const thumbSrc = getVisualImageSrc(snap.visual);
      if (thumbSrc) {
        const thumb = document.createElement("img");
        thumb.className = "archive-card-thumb";
        thumb.src = thumbSrc;
        thumb.alt = `${trip.name} 시각화 썸네일`;
        li.appendChild(thumb);
      }

      const body = document.createElement("div");
      body.className = "archive-card-body";

      const top = document.createElement("div");
      top.className = "archive-card-top";

      const modePill = document.createElement("span");
      modePill.className = "archive-mode-pill" + (tripMode === "domestic" ? " is-domestic" : "");
      modePill.textContent = tripMode === "domestic" ? "🚗 국내여행" : "✈️ 해외여행";
      top.appendChild(modePill);

      if (isCurrent) {
        const curPill = document.createElement("span");
        curPill.className = "archive-current-pill";
        curPill.textContent = "편집 중";
        top.appendChild(curPill);
      }

      const nameH4 = document.createElement("h4");
      nameH4.className = "archive-card-name";
      nameH4.textContent = trip.name || "이름 없는 여행";

      const meta = document.createElement("div");
      meta.className = "archive-card-meta";

      const sDate = parseLocalDate(snap.startDate);
      const eDate = parseLocalDate(snap.endDate);
      let dateText = "날짜 미정";
      if (sDate && eDate) {
        const days = Math.max(1, Math.round((eDate.getTime() - sDate.getTime()) / 86400000) + 1);
        const dur = days === 1 ? "당일치기" : `${days - 1}박 ${days}일`;
        dateText = `${snap.startDate} ~ ${snap.endDate} (${dur})`;
      }

      const adults = Math.max(1, Math.min(8, Number(snap.adults) || 1));
      const totalExp = Array.isArray(snap.expenses)
        ? snap.expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
        : 0;

      const metaItems = [
        `📅 ${dateText}`,
        `👤 성인 ${adults}명`,
        `💳 총 ${formatCurrency(totalExp)}`,
      ];
      metaItems.forEach((txt) => {
        const span = document.createElement("span");
        span.textContent = txt;
        meta.appendChild(span);
      });

      const updatedP = document.createElement("div");
      updatedP.className = "archive-card-updated";
      updatedP.textContent = trip.updatedAt ? `마지막 수정: ${formatDateTimeShort(trip.updatedAt)}` : "";

      const actions = document.createElement("div");
      actions.className = "archive-card-actions";

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn-primary btn-xs";
      openBtn.textContent = "열기 / 수정";
      openBtn.addEventListener("click", () => {
        saveState();
        currentMode = tripMode;
        try {
          localStorage.setItem(ACTIVE_MODE_KEY, currentMode);
        } catch {
          // ignore
        }
        state = normalizeLoadedState(cloneTripSnapshot(snap), tripMode);
        state.mode = tripMode;
        state.currentSavedTripId = trip.id;
        state.currentSavedTripName = trip.name;
        resetTransientUiState();
        saveState();
        renderAll();
        closeArchiveModal();
      });

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "action-chip";
      renameBtn.textContent = "이름 변경";
      renameBtn.addEventListener("click", () => openSaveTripModal("rename", trip.id));

      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.className = "action-chip";
      dupBtn.textContent = "복제";
      dupBtn.addEventListener("click", () => {
        const copyId = generateId();
        const copyName = `${trip.name} (복사본)`;
        const copySnap = cloneTripSnapshot(snap);
        copySnap.currentSavedTripId = copyId;
        copySnap.currentSavedTripName = copyName;
        archiveTrips.unshift({
          id: copyId,
          name: copyName,
          mode: tripMode,
          updatedAt: new Date().toISOString(),
          snapshot: copySnap,
        });
        saveArchiveTrips();
        renderModeAndArchiveHeader();
        renderArchiveList();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "action-chip is-danger";
      delBtn.textContent = "삭제";
      delBtn.addEventListener("click", () => {
        const ok = window.confirm(`'${trip.name}' 일정을 보관함에서 삭제할까요?`);
        if (!ok) return;
        archiveTrips = archiveTrips.filter((item) => item.id !== trip.id);
        saveArchiveTrips();
        if (state.currentSavedTripId === trip.id) {
          state.currentSavedTripId = null;
          state.currentSavedTripName = "";
          saveState();
        }
        renderModeAndArchiveHeader();
        renderArchiveList();
      });

      actions.appendChild(openBtn);
      actions.appendChild(renameBtn);
      actions.appendChild(dupBtn);
      actions.appendChild(delBtn);

      body.appendChild(top);
      body.appendChild(nameH4);
      body.appendChild(meta);
      body.appendChild(updatedP);
      body.appendChild(actions);

      li.appendChild(body);
      el.archiveList.appendChild(li);
    });
  }

  function openArchiveModal() {
    renderArchiveList();
    el.archiveModal.hidden = false;
  }

  function closeArchiveModal() {
    el.archiveModal.hidden = true;
  }

  el.openArchiveBtn.addEventListener("click", openArchiveModal);
  el.closeArchiveModalBtn.addEventListener("click", closeArchiveModal);
  el.archiveModal.addEventListener("click", (e) => {
    if (e.target === el.archiveModal) closeArchiveModal();
  });

  el.archiveFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeArchiveFilter = btn.getAttribute("data-archive-filter") || "all";
      renderArchiveList();
    });
  });

  // ==========================================================
  // 나노바나나(Nano Banana) 일정 시각화
  // ==========================================================
  el.visualPanelToggleBtn.addEventListener("click", () => {
    const willOpen = el.visualPanelBody.hidden;
    el.visualPanelBody.hidden = !willOpen;
    el.visualPanelToggleBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    el.visualPanelChevron.textContent = willOpen ? "접기 ▲" : "펼치기 ▼";
  });

  el.visualStyleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const style = btn.getAttribute("data-visual-style") || "map";
      state.visual.style = style;
      saveState();
      renderVisualPanel();
    });
  });

  el.visualRatioBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const ratio = btn.getAttribute("data-visual-ratio") || "3:4";
      state.visual.aspectRatio = ratio;
      saveState();
      renderVisualPanel();
    });
  });

  async function runVisualGeneration() {
    showHint(el.visualErrorHint, "");

    const totalDays = getTotalDays();
    const daySummaries = [];
    for (let d = 1; d <= totalDays; d += 1) {
      const list = Array.isArray(state.schedulesByDay[String(d)]) ? [...state.schedulesByDay[String(d)]] : [];
      list.sort((a, b) => {
        if (a.time && b.time) return a.time.localeCompare(b.time);
        if (a.time && !b.time) return -1;
        if (!a.time && b.time) return 1;
        return 0;
      });
      if (list.length > 0) {
        daySummaries.push({
          day: d,
          spots: list.map((s) => ({
            time: s.time || "",
            place: s.place,
            memo: s.memo || "",
          })),
        });
      }
    }

    if (daySummaries.length === 0) {
      showHint(el.visualErrorHint, "시각화할 일정이 없습니다. 먼저 일차별 일정을 추가하거나 AI로 일정을 생성해 주세요.");
      return;
    }

    if (window.location.protocol === "file:") {
      showHint(
        el.visualErrorHint,
        "일정 시각화는 로컬 서버가 필요합니다. 폴더 안의 '실행하기.bat'을 실행해 http://localhost:3000 으로 접속해 주세요."
      );
      return;
    }

    const confirmedHotels = [];
    const totalNights = Math.max(0, totalDays - 1);
    if (state.hotels.confirmedByKey?.all?.name) {
      confirmedHotels.push({ label: `전체 ${totalNights}박`, name: state.hotels.confirmedByKey.all.name });
    } else {
      for (let n = 1; n <= totalNights; n += 1) {
        const conf = state.hotels.confirmedByKey?.[String(n)];
        if (conf && conf.name) {
          confirmedHotels.push({ label: `${n}박 차`, name: conf.name });
        }
      }
    }

    const destination = (state.aiItinerary.city || getDefaultBaseCity() || state.title || "").trim();
    const totalExpenses = (state.expenses || []).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    el.generateVisualBtn.disabled = true;
    el.visualRegenerateBtn.disabled = true;
    el.generateVisualBtnText.textContent = "아트 디렉터 정제 및 2K 지도 생성 중...";
    el.visualLoadingBox.hidden = false;

    try {
      const response = await fetch("/api/visualize-itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: currentMode,
          title: state.title.trim() || `${destination || "여행"} 일정`,
          destination,
          startDate: state.startDate,
          endDate: state.endDate,
          tripNights: totalNights,
          tripDays: totalDays,
          adults: getCurrentAdults(),
          transport:
            currentMode === "domestic" && state.domesticTransport?.tab === "car"
              ? "자차 / 렌터카"
              : (state.aiItinerary.transport || "대중교통·도보"),
          confirmedHotels,
          daySummaries,
          totalExpenses,
          style: state.visual.style || "map",
          aspectRatio: state.visual.aspectRatio || "3:4",
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "일정 시각화 이미지 생성에 실패했습니다.");
      }

      state.visual = {
        imageUrl: data.imageUrl || data.imageDataUrl || "",
        imageDataUrl: data.imageDataUrl || "",
        style: data.style || state.visual.style,
        aspectRatio: data.aspectRatio || state.visual.aspectRatio,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      saveState();
      renderVisualPanel();
    } catch (err) {
      const msg =
        err && err.message === "Failed to fetch"
          ? "로컬 백엔드 서버(http://localhost:3000)에 연결할 수 없습니다. '실행하기.bat'으로 서버를 실행해 주세요."
          : err.message || "일정 시각화 이미지 생성 중 오류가 발생했습니다.";
      showHint(el.visualErrorHint, msg);
    } finally {
      el.generateVisualBtn.disabled = false;
      el.visualRegenerateBtn.disabled = false;
      el.generateVisualBtnText.textContent = "일정 이미지 생성하기";
      el.visualLoadingBox.hidden = true;
    }
  }

  el.generateVisualBtn.addEventListener("click", runVisualGeneration);
  el.visualRegenerateBtn.addEventListener("click", runVisualGeneration);

  function closeLightbox() {
    el.visualLightboxModal.hidden = true;
    el.lightboxImg.removeAttribute("src");
  }

  el.visualZoomBtn.addEventListener("click", () => {
    const imgSrc = getVisualImageSrc(state.visual);
    if (!imgSrc) return;
    el.lightboxImg.src = imgSrc;
    el.visualLightboxModal.hidden = false;
  });

  el.closeLightboxBtn.addEventListener("click", closeLightbox);
  el.visualLightboxModal.addEventListener("click", (e) => {
    if (e.target === el.visualLightboxModal) closeLightbox();
  });

  // ==========================================================
  // 일차별 색상·순서 번호 벌룬 지도 (Leaflet) & 구글 지도 경로 / My Maps CSV
  // ==========================================================
  function getSortedDayEntries() {
    const totalDays = getTotalDays();
    const entries = [];
    for (let d = 1; d <= totalDays; d += 1) {
      const raw = Array.isArray(state.schedulesByDay[String(d)]) ? [...state.schedulesByDay[String(d)]] : [];
      raw.sort((a, b) => {
        if (a.time && b.time) return a.time.localeCompare(b.time);
        if (a.time && !b.time) return -1;
        if (!a.time && b.time) return 1;
        return 0;
      });
      if (raw.length > 0) {
        entries.push({ day: d, items: raw });
      }
    }
    return entries;
  }

  function buildGoogleMapsRouteUrl(dayEntry) {
    const items = dayEntry.items || [];
    if (items.length === 0) return "";
    const queries = items.map((it) => resolveScheduleMapQuery(it));
    if (queries.length === 1) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queries[0])}`;
    }
    const origin = encodeURIComponent(queries[0]);
    const destination = encodeURIComponent(queries[queries.length - 1]);
    if (queries.length === 2) {
      return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;
    }
    const waypoints = encodeURIComponent(queries.slice(1, -1).join("|"));
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${waypoints}`;
  }

  function isValidCoord(val, maxAbs) {
    return typeof val === "number" && Number.isFinite(val) && val !== 0 && Math.abs(val) <= maxAbs;
  }

  function hasValidCoords(item) {
    return Boolean(item && isValidCoord(item.lat, 90) && isValidCoord(item.lng, 180));
  }

  async function ensureScheduleCoordinates(dayEntries) {
    const missing = [];
    dayEntries.forEach(({ day, items }) => {
      items.forEach((it, idx) => {
        if (!hasValidCoords(it)) {
          const key = `${day}::${idx}::${it.id || it.place}`;
          missing.push({ key, day, item: it });
        }
      });
    });

    if (missing.length === 0) return;

    if (window.location.protocol === "file:") {
      showHint(
        el.courseMapErrorHint,
        "로컬 백엔드(http://localhost:3000)로 실행하면 누락된 장소 좌표를 자동으로 지도에 배치할 수 있습니다."
      );
      return;
    }

    el.courseMapStatusText.textContent = "장소 위치를 지도에 배치하는 중...";

    const defaultCity = (state.aiItinerary.city || getDefaultBaseCity() || "").trim();
    const placesPayload = missing.map(({ key, item }) => {
      const noteParts = [];
      if (item.city && item.city !== defaultCity) noteParts.push(item.city);
      if (item.memo) noteParts.push(item.memo);
      return {
        key,
        place: String(item.place || "").trim(),
        note: noteParts.join(" · ").slice(0, 120),
      };
    });

    try {
      const res = await fetch("/api/geocode-places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: defaultCity,
          travelMode: currentMode,
          places: placesPayload,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !Array.isArray(data.results)) {
        showHint(
          el.courseMapErrorHint,
          (data && data.error) || "일부 장소의 좌표를 불러오지 못했습니다. 아래 구글 지도 경로 버튼을 이용해 주세요."
        );
        return;
      }

      const resultByKey = new Map();
      data.results.forEach((row) => {
        if (row && typeof row.key === "string") {
          resultByKey.set(row.key, row);
        }
      });

      let updatedAny = false;
      missing.forEach(({ key, day, item }) => {
        const matched = resultByKey.get(key);
        if (!matched) return;
        const lat = Number(matched.lat);
        const lng = Number(matched.lng);
        if (!isValidCoord(lat, 90) || !isValidCoord(lng, 180)) return;

        const cleanLat = Number(lat.toFixed(6));
        const cleanLng = Number(lng.toFixed(6));
        const dayArr = state.schedulesByDay[String(day)];
        const target = Array.isArray(dayArr) ? dayArr.find((s) => s.id === item.id) : null;
        if (target) {
          target.lat = cleanLat;
          target.lng = cleanLng;
        }
        item.lat = cleanLat;
        item.lng = cleanLng;
        updatedAny = true;
      });

      if (updatedAny) {
        saveState();
      }
    } catch {
      showHint(
        el.courseMapErrorHint,
        "장소 좌표 조회 중 일시적인 오류가 발생했습니다. 아래 구글 지도 경로 버튼을 이용해 주세요."
      );
    }
  }

  function renderCourseMapFiltersAndRoutes(dayEntries) {
    el.courseMapFilters.innerHTML = "";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "map-filter-btn" + (courseMapActiveFilter === "all" ? " is-active" : "");
    allBtn.textContent = "전체 일차 보기";
    allBtn.addEventListener("click", () => {
      courseMapActiveFilter = "all";
      renderCourseMapFiltersAndRoutes(dayEntries);
      renderCourseMapLayers(dayEntries);
    });
    el.courseMapFilters.appendChild(allBtn);

    el.courseMapRouteButtons.innerHTML = "";

    dayEntries.forEach((entry) => {
      const color = getDayColor(entry.day);
      const dayKey = String(entry.day);

      const filterBtn = document.createElement("button");
      filterBtn.type = "button";
      filterBtn.className = "map-filter-btn" + (courseMapActiveFilter === dayKey ? " is-active" : "");
      const dot = document.createElement("span");
      dot.className = "map-color-dot";
      dot.style.backgroundColor = color;
      filterBtn.append(dot, document.createTextNode(`Day ${entry.day}`));
      filterBtn.addEventListener("click", () => {
        courseMapActiveFilter = dayKey;
        renderCourseMapFiltersAndRoutes(dayEntries);
        renderCourseMapLayers(dayEntries);
      });
      el.courseMapFilters.appendChild(filterBtn);

      const routeUrl = buildGoogleMapsRouteUrl(entry);
      if (routeUrl) {
        const routeLink = document.createElement("a");
        routeLink.className = "btn-google-flight-link";
        routeLink.href = routeUrl;
        routeLink.target = "_blank";
        routeLink.rel = "noopener noreferrer";
        const rDot = document.createElement("span");
        rDot.className = "map-color-dot";
        rDot.style.backgroundColor = color;
        routeLink.append(rDot, document.createTextNode(`Day ${entry.day} 구글 지도 경로 ↗`));
        el.courseMapRouteButtons.appendChild(routeLink);
      }
    });
  }

  function renderCourseMapLayers(dayEntries) {
    showHint(el.courseMapErrorHint, "");
    if (typeof window.L === "undefined") {
      showHint(el.courseMapErrorHint, "Leaflet 지도 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
      return;
    }

    if (!courseMapInstance) {
      courseMapInstance = window.L.map(el.courseMapCanvas, { zoomControl: true }).setView([37.5665, 126.978], 11);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(courseMapInstance);
      courseMapLayerGroup = window.L.layerGroup().addTo(courseMapInstance);
    }

    courseMapLayerGroup.clearLayers();
    const visibleEntries =
      courseMapActiveFilter === "all"
        ? dayEntries
        : dayEntries.filter((e) => String(e.day) === courseMapActiveFilter);

    const escapeHtml = (s) =>
      String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    // Group markers sharing nearly identical coordinates (within 4 decimals) to apply circular offsets
    const coordBuckets = new Map();
    const markerMetaByKey = new Map();
    visibleEntries.forEach((entry) => {
      entry.items.forEach((item, idx) => {
        if (!hasValidCoords(item)) return;
        const itemKey = `${entry.day}::${idx}::${item.id || item.place}`;
        const qKey = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
        const meta = {
          itemKey,
          day: entry.day,
          seq: idx + 1,
          item,
          rawLat: item.lat,
          rawLng: item.lng,
          plotLat: item.lat,
          plotLng: item.lng,
          marker: null,
        };
        markerMetaByKey.set(itemKey, meta);
        if (!coordBuckets.has(qKey)) coordBuckets.set(qKey, []);
        coordBuckets.get(qKey).push(meta);
      });
    });

    coordBuckets.forEach((bucket) => {
      if (bucket.length <= 1) return;
      const radiusDeg = 0.00036; // ~40m circular separation so overlapping pins stay clickable
      bucket.forEach((meta, i) => {
        const angle = (2 * Math.PI * i) / bucket.length;
        const cosLat = Math.max(0.2, Math.cos((meta.rawLat * Math.PI) / 180));
        meta.plotLat = Number((meta.rawLat + radiusDeg * Math.sin(angle)).toFixed(6));
        meta.plotLng = Number((meta.rawLng + (radiusDeg / cosLat) * Math.cos(angle)).toFixed(6));
      });
    });

    const allBounds = [];
    let plottedCount = 0;
    let totalCount = 0;

    visibleEntries.forEach((entry) => {
      const color = getDayColor(entry.day);
      const dayCoords = [];

      entry.items.forEach((item, idx) => {
        totalCount += 1;
        const itemKey = `${entry.day}::${idx}::${item.id || item.place}`;
        const meta = markerMetaByKey.get(itemKey);
        if (!meta) return;

        const seq = idx + 1;
        const latLng = [meta.plotLat, meta.plotLng];
        dayCoords.push(latLng);
        allBounds.push(latLng);
        plottedCount += 1;

        const icon = window.L.divIcon({
          className: "course-balloon-marker",
          html: `<div class="course-balloon-pin" style="background:${color};">${seq}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
          popupAnchor: [0, -16],
        });

        const popupHtml = `
          <div style="font-family:'Noto Sans KR',sans-serif;min-width:160px;">
            <div style="font-size:11px;font-weight:700;color:${color};margin-bottom:2px;">Day ${entry.day} - ${seq}번</div>
            <div style="font-size:14px;font-weight:700;color:#191f28;">${escapeHtml(item.place)}</div>
            ${item.time ? `<div style="font-size:12px;color:#4e5968;margin-top:2px;">🕒 ${escapeHtml(item.time)}</div>` : ""}
            ${item.memo ? `<div style="font-size:12px;color:#4e5968;margin-top:3px;">${escapeHtml(item.memo)}</div>` : ""}
          </div>
        `;

        meta.marker = window.L.marker(latLng, { icon }).bindPopup(popupHtml).addTo(courseMapLayerGroup);
      });

      if (dayCoords.length >= 2) {
        window.L.polyline(dayCoords, {
          color,
          weight: 3.5,
          opacity: 0.85,
          dashArray: "7, 6",
        }).addTo(courseMapLayerGroup);
      }
    });

    if (el.courseMapPlaceChips) {
      el.courseMapPlaceChips.innerHTML = "";
      visibleEntries.forEach((entry) => {
        const color = getDayColor(entry.day);
        entry.items.forEach((item, idx) => {
          const seq = idx + 1;
          const itemKey = `${entry.day}::${idx}::${item.id || item.place}`;
          const meta = markerMetaByKey.get(itemKey);

          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "course-place-chip" + (meta && meta.marker ? "" : " is-missing");

          const dot = document.createElement("span");
          dot.className = "map-color-dot";
          dot.style.backgroundColor = meta && meta.marker ? color : "#9ca3af";

          const label = document.createTextNode(`Day ${entry.day} - ${seq}. ${item.place || "장소 미지정"}`);
          chip.append(dot, label);

          if (meta && meta.marker) {
            chip.addEventListener("click", () => {
              el.courseMapPlaceChips.querySelectorAll(".course-place-chip.is-active").forEach((b) => {
                b.classList.remove("is-active");
              });
              chip.classList.add("is-active");
              const targetLatLng = meta.marker.getLatLng();
              const targetZoom = Math.max(courseMapInstance.getZoom() || 13, 15);
              courseMapInstance.flyTo(targetLatLng, targetZoom, { duration: 0.35 });
              setTimeout(() => {
                if (meta.marker) meta.marker.openPopup();
              }, 380);
            });
          } else {
            chip.disabled = true;
            chip.title = "좌표를 확인하지 못한 장소입니다.";
          }

          el.courseMapPlaceChips.appendChild(chip);
        });
      });
    }

    setTimeout(() => {
      if (courseMapInstance) {
        courseMapInstance.invalidateSize();
        if (allBounds.length === 1) {
          courseMapInstance.setView(allBounds[0], 14);
        } else if (allBounds.length > 1) {
          courseMapInstance.fitBounds(allBounds, { padding: [45, 45], maxZoom: 15 });
        }
      }
    }, 80);

    if (plottedCount === 0) {
      el.courseMapStatusText.textContent = "좌표를 찾은 장소가 없어 아래 구글 지도 경로 버튼을 이용해 주세요.";
    } else if (plottedCount < totalCount) {
      el.courseMapStatusText.textContent = `전체 ${totalCount}개 중 ${plottedCount}개 장소가 지도에 표시되었습니다. (회색 칩은 좌표 미확인 장소)`;
    } else {
      el.courseMapStatusText.textContent = `총 ${plottedCount}개 장소가 일차별 색상·순서 번호 벌룬으로 표시되었습니다.`;
    }
  }

  async function openCourseMapModal() {
    const dayEntries = getSortedDayEntries();
    if (dayEntries.length === 0) {
      window.alert("지도에 표시할 일정이 없습니다. 먼저 일차별 일정을 추가하거나 AI로 일정을 생성해 주세요.");
      return;
    }

    courseMapActiveFilter = "all";
    el.courseMapModal.hidden = false;
    el.courseMapStatusText.textContent = "일차별 코스를 지도에 준비하고 있습니다...";
    renderCourseMapFiltersAndRoutes(dayEntries);
    renderCourseMapLayers(dayEntries);

    await ensureScheduleCoordinates(dayEntries);
    if (!el.courseMapModal.hidden) {
      renderCourseMapLayers(dayEntries);
    }
  }

  function closeCourseMapModal() {
    el.courseMapModal.hidden = true;
  }

  function downloadMyMapsCsv() {
    const dayEntries = getSortedDayEntries();
    if (dayEntries.length === 0) return;

    const csvEscape = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = [["일차", "방문순서", "장소명", "시간", "메모", "위도", "경도"].map(csvEscape).join(",")];

    dayEntries.forEach((entry) => {
      entry.items.forEach((item, idx) => {
        rows.push(
          [
            `Day ${entry.day}`,
            idx + 1,
            item.place,
            item.time || "",
            item.memo || "",
            typeof item.lat === "number" ? item.lat : "",
            typeof item.lng === "number" ? item.lng : "",
          ]
            .map(csvEscape)
            .join(",")
        );
      });
    });

    const csvContent = "\uFEFF" + rows.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (state.title || state.aiItinerary.city || "travel-course")
      .replace(/[\\/:*?"<>|]/g, "")
      .trim() || "travel-course";
    a.href = url;
    a.download = `${safeName}_mymaps.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  el.openCourseMapBtn.addEventListener("click", openCourseMapModal);
  el.closeCourseMapModalBtn.addEventListener("click", closeCourseMapModal);
  el.courseMapModal.addEventListener("click", (e) => {
    if (e.target === el.courseMapModal) closeCourseMapModal();
  });
  el.downloadMyMapsCsvBtn.addEventListener("click", downloadMyMapsCsv);

  // ==========================================================
  // 6대 통합 기능 컨트롤러 (환율·날씨·우천플랜B·렌트카·내보내기·백업)
  // ==========================================================
  let toastTimer = null;
  function showToast(msg) {
    if (!el.appToast) return;
    el.appToast.textContent = msg;
    el.appToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.appToast.hidden = true;
    }, 2800);
  }

  // --- 기준 환율 & 환전 계산기 이벤트 ---
  el.exchangeRateToggleBtn.addEventListener("click", () => {
    state.exchangeRatesExpanded = !Boolean(state.exchangeRatesExpanded);
    saveState();
    renderExchangeRateBar();
  });

  [
    ["JPY", el.rateJpyInput],
    ["USD", el.rateUsdInput],
    ["EUR", el.rateEurInput],
    ["TWD", el.rateTwdInput],
    ["VND", el.rateVndInput],
    ["THB", el.rateThbInput],
  ].forEach(([code, inputEl]) => {
    inputEl.addEventListener("input", () => {
      const val = Number(inputEl.value);
      if (!Number.isFinite(val) || val <= 0) return;
      state.exchangeRates[code] = val;
      recalculateForeignExpenses();
      saveState();
      renderExpenses();
    });
  });

  el.fetchExchangeRateBtn.addEventListener("click", async () => {
    if (window.location.protocol === "file:") {
      showHint(el.expenseErrorHint, "실시간 환율 조회는 로컬 서버 실행 시 지원됩니다.");
      return;
    }
    el.fetchExchangeRateBtn.disabled = true;
    el.fetchExchangeRateBtn.textContent = "조회 중...";
    try {
      const res = await fetch("/api/exchange-rate");
      const data = await res.json();
      if (res.ok && data.ok && data.rates) {
        state.exchangeRates = { ...DEFAULT_EXCHANGE_RATES, ...data.rates };
        const d = new Date();
        state.exchangeRatesUpdatedAt = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${data.source === "live" ? "실시간" : "기본"}`;
        recalculateForeignExpenses();
        saveState();
        renderExpenses();
        showToast("기준 환율이 업데이트되었습니다.");
      }
    } catch {
      showHint(el.expenseErrorHint, "환율 정보를 가져오지 못했습니다.");
    } finally {
      el.fetchExchangeRateBtn.disabled = false;
      el.fetchExchangeRateBtn.textContent = "🔄 최신 환율";
    }
  });

  el.cashCalcTargetCurrency.addEventListener("change", (e) => {
    state.cashTargetCurrency = e.target.value || "JPY";
    state.cashTargetCurrencyManual = true;
    saveState();
    renderCashCalculator();
  });

  el.cashBufferCheckbox.addEventListener("change", () => {
    state.includeCashBuffer = Boolean(el.cashBufferCheckbox.checked);
    saveState();
    renderCashCalculator();
  });

  // --- 예상 날씨 & 옷차림 브리핑 ---
  let weatherAutoTimer = null;

  function getWeatherTargetCity() {
    return (state.aiItinerary?.city || getDefaultBaseCity() || "").trim();
  }

  function renderWeatherBriefing() {
    const w = state.weather || defaultWeatherState();
    const city = getWeatherTargetCity();
    const hasDates = Boolean(parseLocalDate(state.startDate) && parseLocalDate(state.endDate));

    if (!hasDates || !city) {
      el.weatherSourceBadge.hidden = true;
      el.weatherTempSummary.hidden = true;
      el.weatherBriefingContent.hidden = true;
      el.weatherBriefingEmpty.hidden = false;
      return;
    }

    const expectedKey = `${currentMode}|${city}|${state.startDate}|${state.endDate}`;
    if (w.key !== expectedKey && (!Array.isArray(w.daily) || w.daily.length === 0)) {
      el.weatherSourceBadge.hidden = true;
      el.weatherTempSummary.hidden = true;
      el.weatherBriefingContent.hidden = true;
      el.weatherBriefingEmpty.hidden = false;
    }

    if (Array.isArray(w.daily) && w.daily.length > 0) {
      el.weatherBriefingEmpty.hidden = true;
      el.weatherBriefingContent.hidden = false;

      const isLive = w.forecastType === "live_forecast";
      el.weatherSourceBadge.textContent = isLive ? "📡 실시간 기상 예보" : "📅 전년도 동기간 기상 기반 예상 날씨";
      el.weatherSourceBadge.classList.toggle("is-historical", !isLive);
      el.weatherSourceBadge.hidden = false;

      if (typeof w.tempMinOverall === "number" && typeof w.tempMaxOverall === "number") {
        el.weatherTempSummary.textContent = `${w.city || city} · ${w.tempMinOverall}°C ~ ${w.tempMaxOverall}°C`;
        el.weatherTempSummary.hidden = false;
      }

      el.weatherOverallText.textContent = w.overallSummary || "";
      el.weatherOutfitText.textContent = w.outfitGuide ? `👔 추천 옷차림: ${w.outfitGuide}` : "";

      el.weatherDailyStrip.innerHTML = "";
      w.daily.forEach((d) => {
        const chip = document.createElement("div");
        chip.className = "weather-day-chip" + (d.isRainOrSnow ? " is-rain" : "");
        const top = document.createElement("div");
        top.className = "weather-day-chip-top";
        top.innerHTML = `<span>Day ${d.day} (${String(d.date).slice(5)})</span><span>${d.icon}</span>`;

        const temp = document.createElement("div");
        temp.className = "weather-day-chip-temp";
        temp.textContent = `${d.tempMin}°C / ${d.tempMax}°C · 강수 ${d.precipProb}%`;

        const tip = document.createElement("div");
        tip.className = "weather-day-chip-sub";
        tip.textContent = d.tip || d.label;

        chip.append(top, temp, tip);
        el.weatherDailyStrip.appendChild(chip);
      });
    }

    if (w.key !== expectedKey && window.location.protocol !== "file:") {
      clearTimeout(weatherAutoTimer);
      weatherAutoTimer = setTimeout(() => {
        const latestCity = getWeatherTargetCity();
        const latestKey = `${currentMode}|${latestCity}|${state.startDate}|${state.endDate}`;
        if (latestCity && parseLocalDate(state.startDate) && parseLocalDate(state.endDate) && state.weather?.key !== latestKey) {
          fetchWeatherBriefing(true);
        }
      }, 850);
    }
  }

  async function fetchWeatherBriefing(isSilent = false) {
    const city = getWeatherTargetCity();
    if (!city || !parseLocalDate(state.startDate) || !parseLocalDate(state.endDate)) {
      if (!isSilent) showHint(el.weatherErrorHint, "상단 날짜와 여행지 도시를 먼저 입력해 주세요.");
      return;
    }
    if (window.location.protocol === "file:") {
      if (!isSilent) showHint(el.weatherErrorHint, "날씨 조회는 로컬 서버 실행 시 지원됩니다.");
      return;
    }

    showHint(el.weatherErrorHint, "");
    el.weatherBriefingEmpty.hidden = true;
    el.weatherLoadingBox.hidden = false;
    el.refreshWeatherBtn.disabled = true;

    try {
      const res = await fetch("/api/weather-forecast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          startDate: state.startDate,
          endDate: state.endDate,
          travelMode: currentMode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "날씨 정보를 불러오지 못했습니다.");
      }

      const key = `${currentMode}|${city}|${state.startDate}|${state.endDate}`;
      state.weather = {
        key,
        city: data.city || city,
        coords:
          data.coords &&
          typeof data.coords === "object" &&
          Number.isFinite(Number(data.coords.lat)) &&
          Number.isFinite(Number(data.coords.lng))
            ? { lat: Number(data.coords.lat), lng: Number(data.coords.lng) }
            : null,
        forecastType: data.forecastType || "seasonal_historical",
        tempMinOverall: data.tempMinOverall,
        tempMaxOverall: data.tempMaxOverall,
        overallSummary: data.overallSummary || "",
        outfitGuide: data.outfitGuide || "",
        weatherPackingList: Array.isArray(data.weatherPackingList) ? data.weatherPackingList : [],
        daily: Array.isArray(data.daily) ? data.daily : [],
      };

      // 영하·눈 예보 시 렌트카 스노우타이어 옵션 자동 제안
      const hasSnowOrCold =
        Number(data.tempMinOverall) <= 1 ||
        (state.weather.daily || []).some((d) => String(d.icon).includes("❄️") || String(d.label).includes("눈"));
      if (hasSnowOrCold && !state.rentalCar.winterGearManual) {
        state.rentalCar.winterGear = true;
      }

      saveState();
      renderWeatherBriefing();
      renderRentalCarPanel();
      renderSchedules();
    } catch (err) {
      if (!isSilent) {
        showHint(el.weatherErrorHint, err.message || "날씨 조회 중 오류가 발생했습니다.");
      }
    } finally {
      el.weatherLoadingBox.hidden = true;
      el.refreshWeatherBtn.disabled = false;
    }
  }

  el.refreshWeatherBtn.addEventListener("click", () => fetchWeatherBriefing(false));

  el.addWeatherPackingBtn.addEventListener("click", () => {
    const list = Array.isArray(state.weather?.weatherPackingList) ? state.weather.weatherPackingList : [];
    if (list.length === 0) {
      showToast("추가할 날씨 맞춤 준비물이 없습니다.");
      return;
    }
    let addedCount = 0;
    list.forEach((txt) => {
      const res = addChecklistItem(txt, { allowAlert: false });
      if (res.added) addedCount += 1;
    });
    saveState();
    renderChecklist();
    showToast(addedCount > 0 ? `날씨 맞춤 준비물 ${addedCount}개를 추가했습니다!` : "이미 모든 날씨 준비물이 체크리스트에 있습니다.");
  });

  // --- 우천 플랜 B 실내 대체 코스 ---
  let pendingPlanBResult = null;

  function renderRainyCompareItems(listEl, items) {
    listEl.innerHTML = "";
    items.forEach((it, idx) => {
      const li = document.createElement("li");
      li.className = "rainy-compare-item";

      const top = document.createElement("div");
      top.className = "rainy-compare-item-top";
      const timeB = document.createElement("strong");
      timeB.textContent = it.time || "시간 미정";
      const placeSpan = document.createElement("span");
      placeSpan.textContent = it.place;
      top.append(timeB, placeSpan);
      if (it.paymentType && it.paymentType !== "card_ok") {
        top.appendChild(createPaymentBadgeEl(it.paymentType, it.estimatedCashPerPersonKRW || 0));
      }

      li.appendChild(top);
      if (idx > 0 && it.transitFromPrev) {
        const tDiv = document.createElement("div");
        tDiv.style.fontSize = "11px";
        tDiv.style.color = "#4e5968";
        tDiv.textContent = `이동: ${it.transitFromPrev}`;
        li.appendChild(tDiv);
      }
      if (it.memo) {
        const mDiv = document.createElement("div");
        mDiv.style.fontSize = "11.5px";
        mDiv.style.color = "#4e5968";
        mDiv.textContent = it.memo;
        li.appendChild(mDiv);
      }
      listEl.appendChild(li);
    });
  }

  async function openRainyPlanBModal() {
    const dayKey = String(state.activeDay);
    const items = Array.isArray(state.schedulesByDay[dayKey]) ? [...state.schedulesByDay[dayKey]] : [];
    if (items.length === 0) return;

    const destination = getWeatherTargetCity();
    if (!destination) {
      window.alert("여행지 도시명을 먼저 입력해 주세요.");
      return;
    }
    if (window.location.protocol === "file:") {
      window.alert("우천 플랜 B 생성은 로컬 서버 실행 시 이용할 수 있습니다.");
      return;
    }

    const start = parseLocalDate(state.startDate);
    const targetDate = start ? addDays(start, state.activeDay - 1) : null;
    const isoDate = targetDate ? toIsoDate(targetDate) : "";
    const weekday = targetDate ? WEEKDAYS_KO[targetDate.getDay()] : "";
    const dayWeather = Array.isArray(state.weather?.daily)
      ? state.weather.daily.find((d) => d.date === isoDate || Number(d.day) === Number(state.activeDay))
      : null;

    const stayHotelName = state.hotels.confirmedByKey?.[dayKey]?.name || state.hotels.confirmedByKey?.all?.name || "";
    const prevNightNum = Number(dayKey) - 1;
    const checkoutHotelName =
      prevNightNum >= 1
        ? state.hotels.confirmedByKey?.[String(prevNightNum)]?.name || state.hotels.confirmedByKey?.all?.name || ""
        : "";
    const confirmedHotel =
      checkoutHotelName && stayHotelName && checkoutHotelName !== stayHotelName
        ? `오전 체크아웃: ${checkoutHotelName} / 숙박: ${stayHotelName}`
        : stayHotelName || checkoutHotelName || "";

    pendingPlanBResult = null;
    el.applyRainyPlanBBtn.hidden = true;
    el.rainyPlanBComparisonWrap.hidden = true;
    if (el.rainyPlanBUsedModelBadge) {
      el.rainyPlanBUsedModelBadge.hidden = true;
      el.rainyPlanBUsedModelBadge.textContent = "";
    }
    showHint(el.rainyPlanBError, "");
    el.rainyPlanBSubtitle.textContent = `Day ${state.activeDay} (${isoDate}) ${destination} · 확정 숙소·식당 동선은 유지하고 야외 일정을 실내 명소로 대체합니다.`;
    el.rainyPlanBModal.hidden = false;
    el.rainyPlanBLoading.hidden = false;

    try {
      const res = await fetch("/api/rainy-plan-b", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelMode: currentMode,
          destination,
          day: state.activeDay,
          date: isoDate,
          weekday,
          weatherSummary: dayWeather ? `${dayWeather.label}, ${dayWeather.tempMin}~${dayWeather.tempMax}°C, 강수확률 ${dayWeather.precipProb}%` : "우천 대비 실내 코스",
          confirmedHotel,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !Array.isArray(data.items)) {
        throw new Error(data.error || "우천 플랜 B 생성에 실패했습니다.");
      }

      pendingPlanBResult = { dayKey, destination, items: data.items };
      el.rainyPlanBReason.textContent = data.planBReason || "";
      if (el.rainyPlanBUsedModelBadge) {
        const modelLabel = formatUsedModelLabel(data);
        if (modelLabel) {
          el.rainyPlanBUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
          el.rainyPlanBUsedModelBadge.hidden = false;
        } else {
          el.rainyPlanBUsedModelBadge.textContent = "";
          el.rainyPlanBUsedModelBadge.hidden = true;
        }
      }
      renderRainyCompareItems(el.rainyOriginalList, items);
      renderRainyCompareItems(el.rainyPlanBList, data.items);
      el.rainyPlanBComparisonWrap.hidden = false;
      el.applyRainyPlanBBtn.hidden = false;
    } catch (err) {
      showHint(el.rainyPlanBError, err.message || "우천 플랜 B 생성 중 오류가 발생했습니다.");
    } finally {
      el.rainyPlanBLoading.hidden = true;
    }
  }

  function closeRainyPlanBModal() {
    el.rainyPlanBModal.hidden = true;
  }

  el.openRainyPlanBBtn.addEventListener("click", openRainyPlanBModal);
  el.closeRainyPlanBModalBtn.addEventListener("click", closeRainyPlanBModal);
  el.cancelRainyPlanBBtn.addEventListener("click", closeRainyPlanBModal);
  el.rainyPlanBModal.addEventListener("click", (e) => {
    if (e.target === el.rainyPlanBModal) closeRainyPlanBModal();
  });

  el.applyRainyPlanBBtn.addEventListener("click", () => {
    if (!pendingPlanBResult) return;
    const { dayKey, destination, items } = pendingPlanBResult;
    state.schedulesByDay[dayKey] = items.map((item) => {
      const restOpts = Array.isArray(item.restaurantOptions) ? item.restaurantOptions : [];
      return {
        id: generateId(),
        time: item.time || "",
        place: item.place,
        memo: item.memo || "",
        hoursInfo: item.hoursInfo || "",
        visitStatus: item.visitStatus || "방문 가능",
        paymentType: item.paymentType || "card_ok",
        estimatedCashPerPersonKRW: Number(item.estimatedCashPerPersonKRW) || 0,
        estimatedAdmissionPerPersonKRW: Number(item.estimatedAdmissionPerPersonKRW) || 0,
        admissionFacilityName: String(item.admissionFacilityName || "").trim(),
        admissionNote: String(item.admissionNote || "").trim(),
        transitFromPrev: String(item.transitFromPrev || "").trim(),
        lat: typeof item.lat === "number" ? item.lat : null,
        lng: typeof item.lng === "number" ? item.lng : null,
        restaurantOptions: restOpts,
        selectedRestaurantRank: restOpts.length > 0 ? (restOpts[0].rank || 1) : null,
        city: destination,
        areaCity: String(item.areaCity || "").trim(),
      };
    });
    syncAllConfirmedHotelsToSchedules();
    syncAllMealExpensesFromItinerary({ replaceExistingMealExpenses: true });
    syncAllAdmissionExpensesFromItinerary({ replaceExistingAdmissionExpenses: true });
    saveState();
    renderSchedules();
    renderExpenses();
    closeRainyPlanBModal();
    showToast(`Day ${dayKey} 일정이 실내 플랜 B 코스로 교체되었습니다!`);
  });

  // --- AI 맞춤 렌트카 추천 & 경비/주차/체크리스트 연동 ---
  function getDefaultRentalPickup() {
    if (currentMode === "domestic") {
      const dom = state.domesticTransport || defaultDomesticTransportState();
      return (dom.carDest || dom.trainDest || dom.busDest || extractCityNameFromAirport(dom.flightDest) || getDefaultBaseCity() || "").trim();
    }
    return (state.flight?.arrival || getDefaultBaseCity() || "").trim();
  }

  function isWinterRentalSuggested() {
    const city = getWeatherTargetCity();
    const w = state.weather;
    if (w && typeof w.tempMinOverall === "number" && w.tempMinOverall <= 1) return true;
    if (w && Array.isArray(w.daily) && w.daily.some((d) => String(d.icon).includes("❄️"))) return true;
    const monthNum = state.startDate ? Number(state.startDate.slice(5, 7)) : 0;
    const isWinterMonth = [11, 12, 1, 2, 3].includes(monthNum);
    return isWinterMonth && /삿포로|홋카이도|오타루|아사히카와|강릉|속초|평창|태백|인제|홍천|제주|산간/.test(city);
  }

  function isSafeRentalHttpUrl(rawUrl) {
    const str = String(rawUrl || "").trim();
    return (
      /^https:\/\/[^\s<>{}]+$/i.test(str) &&
      !str.includes("vertexaisearch.cloud.google.com") &&
      !str.includes("undefined")
    );
  }

  function getRentalSearchParams() {
    const city = getWeatherTargetCity();
    const pickup = (state.rentalCar?.pickupPoint || getDefaultRentalPickup() || city || "").trim();
    const startDate = state.startDate || "";
    const endDate = state.endDate || "";
    const winterGear = Boolean(state.rentalCar?.winterGear);
    const winterQ = winterGear ? " 4WD 스노우타이어" : "";
    const dateQ = startDate && endDate ? ` ${startDate} ${endDate}` : "";
    return { city, pickup, startDate, endDate, winterGear, winterQ, dateQ };
  }

  function buildDynamicRentalPlatformLinks() {
    const { city, pickup, startDate, endDate, winterQ, dateQ } = getRentalSearchParams();
    const areaQ = pickup || (currentMode === "domestic" ? "제주" : "삿포로");
    if (currentMode === "domestic") {
      const isJeju = /제주|cju/i.test(`${areaQ} ${city}`);
      const carmoreQuery = encodeURIComponent(`${areaQ} 카모아 렌트카${winterQ}${dateQ}`);
      return [
        isJeju
          ? { name: "제주패스 렌트카 ↗", url: `https://www.jejupass.com/rentcar` }
          : { name: "KTX·역사 연계 카모아 ↗", url: `https://www.carmore.kr/` },
        { name: "카모아 지역 조회 ↗", url: `https://search.naver.com/search.naver?query=${carmoreQuery}` },
        {
          name: "롯데렌터카 ↗",
          url: `https://www.lotterentacar.net/`,
        },
        {
          name: "SK렌터카 ↗",
          url: `https://www.skcarrental.com/`,
        },
      ];
    }

    const isJapan = /일본|도쿄|오사카|교토|후쿠오카|삿포로|홋카이도|신치토세|간사이|나리타|하네다|오키나와|나하|나고야|기타큐슈|유후인|오타루|하코다테|아사히카와|다카마쓰|마쓰야마|nrt|hnd|kix|fuk|cts|oka|kkj|ngo/i.test(
      `${areaQ} ${city} ${state.flight?.arrival || ""}`
    );
    const klookQuery = encodeURIComponent(`${areaQ} 렌트카${winterQ}`);
    const rentalcarsUrl =
      startDate && endDate
        ? `https://www.google.com/travel/explore?q=${encodeURIComponent(`${areaQ} rental car ${startDate} to ${endDate}${winterQ}`)}`
        : `https://www.rentalcars.com/ko/`;
    return [
      {
        name: "클룩(Klook) 렌트카 ↗",
        url: `https://www.klook.com/ko/search/result/?query=${klookQuery}`,
      },
      {
        name: "렌탈카스닷컴 ↗",
        url: isSafeRentalHttpUrl(rentalcarsUrl) && !rentalcarsUrl.includes("travel/explore")
          ? rentalcarsUrl
          : `https://www.rentalcars.com/ko/`,
      },
      {
        name: "구글 렌트카 일정 검색 ↗",
        url: `https://www.google.com/search?q=${encodeURIComponent(`${areaQ} rental car${dateQ}${winterQ}`)}`,
      },
      ...(isJapan
        ? [{ name: "토요타 렌터카 ↗", url: "https://rent.toyota.co.jp/global_ko/" }]
        : [
            { name: "Sixt 렌트카 ↗", url: "https://www.sixt.com/" },
            { name: "Hertz 렌트카 ↗", url: "https://www.hertz.com/" },
          ]),
    ];
  }

  function buildRentalModelSearchUrl(rec) {
    const { pickup, winterQ, dateQ } = getRentalSearchParams();
    const model = String(rec?.carModelExample || "").trim();
    if (isSafeRentalHttpUrl(rec?.directSearchUrl) && !state.rentalCar?.linksDirty) {
      return rec.directSearchUrl;
    }
    if (currentMode === "domestic") {
      return `https://search.naver.com/search.naver?query=${encodeURIComponent(`${pickup} ${model}${winterQ} 렌트카 예약${dateQ}`)}`;
    }
    return `https://www.klook.com/ko/search/result/?query=${encodeURIComponent(`${pickup} ${model}${winterQ} 렌트카`)}`;
  }

  function buildRentalCompareUrl(rec) {
    const { pickup, winterQ, dateQ } = getRentalSearchParams();
    const model = String(rec?.carModelExample || "").trim();
    return `https://www.google.com/search?q=${encodeURIComponent(`${pickup} ${model}${winterQ} 렌트카 예약${dateQ}`)}`;
  }

  function renderRentalExternalLinks() {
    const dynamicLinks = buildDynamicRentalPlatformLinks();
    const backendLinks = Array.isArray(state.rentalCar?.platformLinks) ? state.rentalCar.platformLinks : [];
    const useBackend = backendLinks.length > 0 && !state.rentalCar?.linksDirty;

    const links = useBackend
      ? backendLinks.map((lnk, idx) => {
          const fb = dynamicLinks[idx] || dynamicLinks[0];
          const safeUrl = isSafeRentalHttpUrl(lnk?.url) ? lnk.url : fb.url;
          return {
            name: String(lnk?.name || fb.name).trim(),
            url: safeUrl,
          };
        })
      : dynamicLinks;

    el.rentalExternalLinks.innerHTML = "";
    links.forEach((lnk) => {
      const a = document.createElement("a");
      a.className = "btn-google-flight-link";
      a.href = lnk.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = lnk.name;
      el.rentalExternalLinks.appendChild(a);
    });
  }

  function sanitizeRentalModelName(rawName) {
    return String(rawName || "").replace(/^예\s*:\s*/i, "").trim();
  }

  function renderRentalCarPanel() {
    const isDomestic = currentMode === "domestic";
    const dom = state.domesticTransport || defaultDomesticTransportState();
    const shouldShowCard = !isDomestic || (dom.tab === "car" && dom.carSubMode === "rental");

    el.rentalCarCard.hidden = !shouldShowCard;
    if (!shouldShowCard) return;

    const rental = state.rentalCar || defaultRentalCarState();
    const isExpanded = isDomestic ? true : Boolean(rental.expanded);
    el.rentalCarBody.hidden = !isExpanded;
    el.rentalCarToggleBtn.hidden = isDomestic;
    el.rentalCarToggleBtn.setAttribute("aria-expanded", isExpanded ? "true" : "false");
    el.rentalCarToggleBtn.textContent = isExpanded ? "접기 ▲" : "펼치기 ▼";
    el.rentalCarHeading.textContent = isDomestic
      ? "🔑 국내 맞춤 렌트카 추천 & 비용 계산"
      : "🚗 현지 렌트카 추천 & 비용 계산 (선택)";

    if (el.rentalCarSubtitle) {
      el.rentalCarSubtitle.hidden = !isExpanded;
    }
    if (el.rentalCollapsedSummary) {
      el.rentalCollapsedSummary.hidden = isExpanded;
      if (!isExpanded) {
        if (rental.confirmed) {
          const price = Number(rental.confirmed.estimatedTotalKRW) || 0;
          const fuel = Number(rental.confirmed.estimatedFuelKRW) || 0;
          const fuelPart = fuel > 0 ? ` + 유류비 약 ${formatCurrency(fuel)}` : "";
          el.rentalCollapsedSummary.textContent = `${sanitizeRentalModelName(rental.confirmed.carModelExample) || "렌트카"} · ${rental.confirmed.rentalDays || 1}일 (${formatCurrency(price)}${fuelPart})`;
        } else {
          el.rentalCollapsedSummary.textContent = "렌트카 미선택 · 펼치기 ▼를 눌러 추천받으세요";
        }
      }
    }

    el.rentalCarStatusPill.textContent = rental.confirmed ? "확정 완료" : "미선택";
    el.rentalCarStatusPill.classList.toggle("is-confirmed", Boolean(rental.confirmed));

    const suggestedPickup = getDefaultRentalPickup();
    if (!rental.pickupPoint && suggestedPickup) {
      rental.pickupPoint = suggestedPickup;
    }
    if (document.activeElement !== el.rentalPickupInput) {
      el.rentalPickupInput.value = rental.pickupPoint || "";
    }
    el.rentalCarClassSelect.value = rental.carClassPref || "전체 추천";

    const suggestWinter = isWinterRentalSuggested();
    if (suggestWinter && !rental.winterGearManual) {
      rental.winterGear = true;
    }
    el.rentalWinterGearToggle.checked = Boolean(rental.winterGear);
    el.rentalWinterSuggestBadge.hidden = !suggestWinter;

    renderRentalExternalLinks();

    const adults = getCurrentAdults();
    if (rental.confirmed) {
      el.confirmedRentalBox.hidden = false;
      el.confirmedRentalTierBadge.textContent = rental.confirmed.tierLabel || "렌트카 확정";
      el.confirmedRentalModelText.textContent = sanitizeRentalModelName(rental.confirmed.carModelExample) || "렌트카";
      el.confirmedRentalDaysText.textContent = `${rental.confirmed.rentalDays || 1}일 완전자차 기준 · 픽업: ${rental.confirmed.pickupPoint || suggestedPickup || "미정"}`;
      el.confirmedRentalTipsText.textContent = rental.confirmed.drivingTips || "";
      const price = Number(rental.confirmed.estimatedTotalKRW) || 0;
      el.confirmedRentalPriceText.textContent = adults >= 2 ? `${adults}명 총 ${formatCurrency(price)}` : formatCurrency(price);
      if (adults >= 2) {
        el.confirmedRentalPricePerPerson.textContent = `1인 약 ${formatCurrency(Math.round(price / adults))}`;
        el.confirmedRentalPricePerPerson.hidden = false;
      } else {
        el.confirmedRentalPricePerPerson.hidden = true;
      }

      if (isSafeRentalHttpUrl(rental.confirmed.reservationUrl)) {
        el.confirmedRentalLink.href = rental.confirmed.reservationUrl;
        el.confirmedRentalLink.hidden = false;
      } else {
        el.confirmedRentalLink.removeAttribute("href");
        el.confirmedRentalLink.hidden = true;
      }

      const fuelCost = Math.max(0, Math.round(Number(rental.confirmed.estimatedFuelKRW) || 0));
      el.confirmedRentalFuelRow.hidden = false;
      el.confirmedRentalFuelText.textContent = `⛽ 예상 기름값 약 ${formatCurrency(fuelCost)}`;
      el.confirmedRentalFuelType.textContent = rental.confirmed.fuelType || "";
      el.confirmedRentalFuelType.hidden = !rental.confirmed.fuelType;
      el.confirmedRentalFuelNote.textContent = rental.confirmed.fuelCalcNote || "";
      el.confirmedRentalFuelNote.hidden = !rental.confirmed.fuelCalcNote;
      el.confirmedRentalFuelIncludeToggle.checked = rental.confirmed.includeFuelInExpenses !== false;
      el.confirmedRentalFuelEditWrap.hidden = !isEditingRentalFuel;
      if (isEditingRentalFuel && document.activeElement !== el.confirmedRentalFuelInput) {
        el.confirmedRentalFuelInput.value = String(fuelCost);
      }
    } else {
      isEditingRentalFuel = false;
      el.confirmedRentalBox.hidden = true;
      el.confirmedRentalFuelRow.hidden = true;
      el.confirmedRentalFuelEditWrap.hidden = true;
      el.confirmedRentalLink.hidden = true;
    }

    const recs = Array.isArray(rental.recommendations) ? rental.recommendations : [];
    if (recs.length > 0) {
      el.rentalResultsWrap.hidden = false;
      el.rentalSummaryText.textContent = rental.summary || "";
      if (el.rentalUsedModelBadge) {
        const modelLabel = formatUsedModelLabel(rental.usedModel);
        if (modelLabel) {
          el.rentalUsedModelBadge.textContent = `AI 모델: ${modelLabel}`;
          el.rentalUsedModelBadge.hidden = false;
        } else {
          el.rentalUsedModelBadge.textContent = "";
          el.rentalUsedModelBadge.hidden = true;
        }
      }
      el.rentalRecommendList.innerHTML = "";
      recs.forEach((rec) => {
        const li = document.createElement("li");
        li.className = "rental-rec-card";

        const top = document.createElement("div");
        top.className = "rental-rec-top";
        const tier = document.createElement("span");
        tier.className = "rental-tier-badge";
        tier.textContent = rec.tierLabel;
        const model = document.createElement("strong");
        model.className = "rental-rec-model";
        model.textContent = sanitizeRentalModelName(rec.carModelExample) || "렌트카";
        const cap = document.createElement("span");
        cap.className = "rental-rec-cap";
        cap.textContent = rec.capacityInfo;
        const reason = document.createElement("p");
        reason.className = "rental-rec-reason";
        reason.textContent = rec.recommendReason;
        const tip = document.createElement("p");
        tip.className = "rental-rec-tip";
        tip.textContent = `💡 ${rec.drivingTips}`;
        top.append(tier, model, cap, reason, tip);

        const bottom = document.createElement("div");
        bottom.className = "rental-rec-bottom";
        const estTotal = Math.max(0, Math.round(Number(rec.estimatedTotalKRW) || 0));
        const estFuel = Math.max(0, Math.round(Number(rec.estimatedFuelKRW) || 0));
        const priceEl = document.createElement("strong");
        priceEl.className = "rental-rec-price";
        priceEl.textContent = `예상 ${formatCurrency(estTotal)}`;
        const dailyEl = document.createElement("span");
        dailyEl.className = "rental-rec-daily";
        dailyEl.textContent = rec.dailyPriceNote || "";

        const fuelBox = document.createElement("div");
        fuelBox.className = "rental-fuel-box";
        const fuelTitle = document.createElement("div");
        fuelTitle.className = "rental-fuel-title";
        fuelTitle.textContent = `⛽ 예상 기름값 약 ${formatCurrency(estFuel)}${rec.fuelType ? ` (${rec.fuelType})` : ""}`;
        fuelBox.appendChild(fuelTitle);
        if (rec.fuelCalcNote) {
          const fuelNote = document.createElement("p");
          fuelNote.className = "rental-fuel-note";
          fuelNote.textContent = rec.fuelCalcNote;
          fuelBox.appendChild(fuelNote);
        }
        const combinedEl = document.createElement("div");
        combinedEl.className = "rental-fuel-combined";
        combinedEl.textContent = `대여+기름값 합산 예상 총액: 약 ${formatCurrency(estTotal + estFuel)}`;
        fuelBox.appendChild(combinedEl);

        const linksBox = document.createElement("div");
        linksBox.className = "rental-rec-links";

        const directUrl = buildRentalModelSearchUrl(rec);
        const directLink = document.createElement("a");
        directLink.className = "btn-google-flight-link";
        directLink.href = directUrl;
        directLink.target = "_blank";
        directLink.rel = "noopener noreferrer";
        directLink.textContent = `🔗 예약 사이트에서 조회 ↗`;

        const compareLink = document.createElement("a");
        compareLink.className = "btn-google-flight-link";
        compareLink.href = buildRentalCompareUrl(rec);
        compareLink.target = "_blank";
        compareLink.rel = "noopener noreferrer";
        compareLink.textContent = `🔍 이 차종 최저가 비교 ↗`;

        linksBox.append(directLink, compareLink);

        const selectBtn = document.createElement("button");
        selectBtn.type = "button";
        selectBtn.className = "btn-select-ai-flight";
        selectBtn.textContent = "이 렌트카로 확정";
        selectBtn.addEventListener("click", () => confirmRentalCar(rec));
        bottom.append(priceEl, dailyEl, fuelBox, linksBox, selectBtn);

        li.append(top, bottom);
        el.rentalRecommendList.appendChild(li);
      });
    } else {
      el.rentalResultsWrap.hidden = true;
      if (el.rentalUsedModelBadge) {
        el.rentalUsedModelBadge.hidden = true;
        el.rentalUsedModelBadge.textContent = "";
      }
    }
  }

  function syncRentalFuelExpense() {
    const confirmed = state.rentalCar && state.rentalCar.confirmed;
    const includeFuel = confirmed && confirmed.includeFuelInExpenses !== false;
    const fuelAmount = confirmed ? Math.max(0, Math.round(Number(confirmed.estimatedFuelKRW) || 0)) : 0;

    if (!confirmed || !includeFuel || fuelAmount <= 0) {
      state.expenses = state.expenses.filter((item) => item.source !== "rental_fuel");
      return;
    }

    const cleanModelName = sanitizeRentalModelName(confirmed.carModelExample) || "렌트카";
    const title = `[렌트카 유류비] ${cleanModelName} (예상)`;
    const existingFuel = state.expenses.find((item) => item.source === "rental_fuel");
    if (existingFuel) {
      existingFuel.category = "교통·항공";
      existingFuel.title = title;
      existingFuel.amount = fuelAmount;
      existingFuel.paymentMethod = "card";
    } else {
      state.expenses.push({
        id: generateId(),
        category: "교통·항공",
        paymentMethod: "card",
        title,
        amount: fuelAmount,
        source: "rental_fuel",
      });
    }
  }

  function confirmRentalCar(rec) {
    const rentalDays = Math.max(1, Number(state.rentalCar.rentalDays) || getTotalDays());
    const pickupPoint = (state.rentalCar.pickupPoint || getDefaultRentalPickup() || "").trim();
    const reservationUrl = buildRentalModelSearchUrl(rec);
    const estFuel = Math.max(0, Math.round(Number(rec.estimatedFuelKRW) || 0));
    const cleanModelName = sanitizeRentalModelName(rec.carModelExample) || "렌트카";
    isEditingRentalFuel = false;
    state.rentalCar.confirmed = {
      tierLabel: rec.tierLabel,
      carModelExample: cleanModelName,
      capacityInfo: rec.capacityInfo,
      estimatedTotalKRW: Math.round(Number(rec.estimatedTotalKRW) || 0),
      dailyPriceNote: rec.dailyPriceNote || "",
      estimatedFuelKRW: estFuel,
      fuelCalcNote: rec.fuelCalcNote || "",
      fuelType: rec.fuelType || "",
      includeFuelInExpenses: true,
      drivingTips: rec.drivingTips || "",
      rentalDays,
      pickupPoint,
      reservationUrl,
    };

    // 1) 경비 기록장 자동 등록/갱신 (대여료 + 유류비)
    const title = `[렌트카] ${cleanModelName} (${rentalDays}일 · 보험포함 예상)`;
    const existing = state.expenses.find((item) => item.source === "rental_car");
    if (existing) {
      existing.category = "교통·항공";
      existing.title = title;
      existing.amount = state.rentalCar.confirmed.estimatedTotalKRW;
    } else {
      state.expenses.push({
        id: generateId(),
        category: "교통·항공",
        paymentMethod: "card",
        title,
        amount: state.rentalCar.confirmed.estimatedTotalKRW,
        source: "rental_car",
      });
    }
    syncRentalFuelExpense();

    // 2) 숙소 주차 조건 자동 연동 (무료 주차 우선)
    state.hotels.parkingPref = "free_first";
    state.aiItinerary.transport = "렌터카";

    // 3) 체크리스트 운전 필수품 자동 추가
    const drivingItems =
      currentMode === "domestic"
        ? ["운전면허증 실물", "스마트폰 차량용 거치대·충전 케이블"]
        : ["국제운전면허증 + 한국 운전면허증 실물 + 여권", "현지 ETC 카드 / 고속도로 패스 수령 확인"];
    drivingItems.forEach((txt) => {
      addChecklistItem(txt, { allowAlert: false });
    });

    saveState();
    renderRentalCarPanel();
    renderHotels();
    renderAiItineraryPanel();
    renderChecklist();
    renderExpenses();
    showToast("렌트카와 예상 유류비가 경비·무료 주차·운전 준비물에 자동 반영되었습니다!");
  }

  el.rentalCarToggleBtn.addEventListener("click", () => {
    if (currentMode === "domestic") return;
    state.rentalCar.expanded = !Boolean(state.rentalCar.expanded);
    saveState();
    renderRentalCarPanel();
  });

  el.rentalPickupInput.addEventListener("input", (e) => {
    state.rentalCar.pickupPoint = e.target.value;
    state.rentalCar.linksDirty = true;
    saveState();
    renderRentalExternalLinks();
    if (Array.isArray(state.rentalCar.recommendations) && state.rentalCar.recommendations.length > 0) {
      renderRentalCarPanel();
    }
  });

  el.rentalCarClassSelect.addEventListener("change", (e) => {
    state.rentalCar.carClassPref = e.target.value;
    saveState();
  });

  el.rentalWinterGearToggle.addEventListener("change", () => {
    state.rentalCar.winterGear = Boolean(el.rentalWinterGearToggle.checked);
    state.rentalCar.winterGearManual = true;
    state.rentalCar.linksDirty = true;
    saveState();
    renderRentalCarPanel();
  });

  el.toggleEditRentalFuelBtn.addEventListener("click", () => {
    if (!state.rentalCar?.confirmed) return;
    isEditingRentalFuel = !isEditingRentalFuel;
    renderRentalCarPanel();
    if (isEditingRentalFuel) {
      el.confirmedRentalFuelInput.focus();
      el.confirmedRentalFuelInput.select();
    }
  });

  el.cancelRentalFuelBtn.addEventListener("click", () => {
    isEditingRentalFuel = false;
    renderRentalCarPanel();
  });

  function applyEditedRentalFuel() {
    if (!state.rentalCar?.confirmed) return;
    const val = Math.max(0, Math.round(Number(el.confirmedRentalFuelInput.value) || 0));
    state.rentalCar.confirmed.estimatedFuelKRW = val;
    isEditingRentalFuel = false;
    syncRentalFuelExpense();
    saveState();
    renderRentalCarPanel();
    renderExpenses();
    showToast("렌트카 예상 기름값이 수정되어 경비에 반영되었습니다.");
  }

  el.saveRentalFuelBtn.addEventListener("click", applyEditedRentalFuel);
  el.confirmedRentalFuelInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyEditedRentalFuel();
    }
  });

  el.confirmedRentalFuelIncludeToggle.addEventListener("change", () => {
    if (!state.rentalCar?.confirmed) return;
    state.rentalCar.confirmed.includeFuelInExpenses = Boolean(el.confirmedRentalFuelIncludeToggle.checked);
    syncRentalFuelExpense();
    saveState();
    renderRentalCarPanel();
    renderExpenses();
    showToast(
      state.rentalCar.confirmed.includeFuelInExpenses
        ? "유류비가 경비 기록장에 포함되었습니다."
        : "유류비가 경비 기록장에서 제외되었습니다."
    );
  });

  el.clearConfirmedRentalBtn.addEventListener("click", () => {
    isEditingRentalFuel = false;
    state.rentalCar.confirmed = null;
    state.expenses = state.expenses.filter(
      (item) => item.source !== "rental_car" && item.source !== "rental_fuel"
    );
    saveState();
    renderRentalCarPanel();
    renderExpenses();
    showToast("렌트카 확정이 해제되어 대여료·유류비가 경비에서 제외되었습니다.");
  });

  el.recommendRentalBtn.addEventListener("click", async () => {
    showHint(el.rentalErrorHint, "");
    const city = getWeatherTargetCity();
    const pickupPoint = (state.rentalCar.pickupPoint || getDefaultRentalPickup() || city).trim();
    if (!pickupPoint && !city) {
      showHint(el.rentalErrorHint, "여행지 또는 픽업 지점을 입력해 주세요.");
      el.rentalPickupInput.focus();
      return;
    }
    if (window.location.protocol === "file:") {
      showHint(el.rentalErrorHint, "AI 렌트카 추천은 로컬 서버 실행 시 이용할 수 있습니다.");
      return;
    }

    const totalDays = Math.max(1, getTotalDays());
    const nights = Math.max(1, totalDays - 1);
    const itineraryPlacesSummary = getSortedDayEntries()
      .map((entry) => {
        const places = (entry.items || [])
          .map((it) => String(it.place || "").trim())
          .filter(Boolean)
          .slice(0, 6);
        return places.length > 0 ? `Day ${entry.day}: ${places.join(" → ")}` : "";
      })
      .filter(Boolean)
      .join(" / ");

    el.recommendRentalBtn.disabled = true;
    el.recommendRentalBtnText.textContent = "AI 렌트카 옵션 분석 중...";
    el.recommendRentalLoading.hidden = false;

    try {
      const res = await fetch("/api/recommend-rental-cars", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelMode: currentMode,
          city: city || pickupPoint,
          pickupPoint: pickupPoint || city,
          startDate: state.startDate,
          endDate: state.endDate,
          nights,
          adults: getCurrentAdults(),
          carClassPref: state.rentalCar.carClassPref || "전체 추천",
          winterGear: Boolean(state.rentalCar.winterGear),
          itineraryPlaces: itineraryPlacesSummary,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "렌트카 추천을 불러오지 못했습니다.");
      }

      state.rentalCar.summary = data.summary || "";
      state.rentalCar.usedModel = formatUsedModelLabel(data);
      state.rentalCar.rentalDays = data.rentalDays || totalDays;
      state.rentalCar.platformLinks = Array.isArray(data.platformLinks) ? data.platformLinks : [];
      state.rentalCar.linksDirty = false;
      state.rentalCar.recommendations = Array.isArray(data.recommendations)
        ? data.recommendations.map((rec) =>
            rec && typeof rec === "object"
              ? { ...rec, carModelExample: sanitizeRentalModelName(rec.carModelExample) }
              : rec
          )
        : [];
      saveState();
      renderRentalCarPanel();
    } catch (err) {
      showHint(el.rentalErrorHint, err.message || "렌트카 추천 중 오류가 발생했습니다.");
    } finally {
      el.recommendRentalBtn.disabled = false;
      el.recommendRentalBtnText.textContent = "AI 맞춤 렌트카 추천받기 (완전자차 포함)";
      el.recommendRentalLoading.hidden = true;
    }
  });

  // --- 모바일 단일 HTML 내보내기, 카톡 요약 복사 & JSON 백업/복원 ---
  async function imageToDataUrl(url) {
    if (!url) return "";
    if (url.startsWith("data:")) return url;
    try {
      const res = await fetch(url);
      if (!res.ok) return "";
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
      });
    } catch {
      return "";
    }
  }

  function computeCashCalcSnapshot() {
    const s = calculateCashNeedSummary();
    return {
      totalKRW: s.totalKRW,
      perPersonKRW: s.perPersonKRW,
      targetCurrency: s.targetCurrency,
    };
  }

  el.exportMobileHtmlBtn.addEventListener("click", async () => {
    const escapeHtml = (s) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const title = (state.title || `${getWeatherTargetCity() || "여행"} 일정표`).trim();
    const adults = getCurrentAdults();
    const totalExpense = state.expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const cashInfo = computeCashCalcSnapshot();
    const foreignCashText =
      currentMode === "domestic"
        ? ""
        : ` (약 ${formatForeignBadgeAmount(convertKRWToCurrency(cashInfo.totalKRW, cashInfo.targetCurrency), cashInfo.targetCurrency)} ${cashInfo.targetCurrency})`;

    const visualDataUrl = await imageToDataUrl(getVisualImageSrc(state.visual));
    const dayEntries = getSortedDayEntries();
    const city = getWeatherTargetCity();

    const transportHtml =
      currentMode === "overseas"
        ? state.flight.confirmed
          ? `<p>✈️ <strong>${escapeHtml(state.flight.airline || "항공권")}</strong> (${escapeHtml(state.flight.departure)} → ${escapeHtml(state.flight.arrival)})<br>가는 편: ${escapeHtml(state.flight.outboundTime || "-")} | 오는 편: ${escapeHtml(state.flight.inboundTime || "-")}</p>`
          : "<p>✈️ 확정 항공편 미입력</p>"
        : state.domesticTransport.confirmed
          ? `<p>🚗 <strong>${escapeHtml(state.domesticTransport.title || "국내 이동수단")}</strong> (${escapeHtml(state.domesticTransport.outbound || "")} ${escapeHtml(state.domesticTransport.inbound || "")})</p>`
          : "<p>🚗 확정 이동수단 미입력</p>";

    const rentalHtml = state.rentalCar?.confirmed
      ? (() => {
          const rc = state.rentalCar.confirmed;
          const fuelAmt = Math.max(0, Math.round(Number(rc.estimatedFuelKRW) || 0));
          const fuelText =
            fuelAmt > 0
              ? ` · ⛽ 예상 기름값 약 ${formatCurrency(fuelAmt)}${rc.includeFuelInExpenses === false ? " (경비 미포함)" : ""}`
              : "";
          const linkText = isSafeRentalHttpUrl(rc.reservationUrl)
            ? ` · <a href="${escapeHtml(rc.reservationUrl)}" target="_blank">예약 사이트 바로가기 ↗</a>`
            : "";
          return `<p>🔑 렌트카: <strong>${escapeHtml(sanitizeRentalModelName(rc.carModelExample) || "렌트카")}</strong> (${rc.rentalDays}일 · 대여 ${formatCurrency(rc.estimatedTotalKRW)}${fuelText})${linkText}</p>`;
        })()
      : "";

    const hotelEntries = Object.entries(state.hotels?.confirmedByKey || {})
      .filter(([, h]) => h && h.name)
      .sort(([aKey], [bKey]) => {
        if (aKey === "all") return -1;
        if (bKey === "all") return 1;
        return (Number(aKey) || 999) - (Number(bKey) || 999);
      });
    const hotelsHtml = hotelEntries.length
      ? `<ul>${hotelEntries
          .map(([k, h]) => {
            const label = k === "all" ? "전체 기간" : `${k}박 차`;
            const rooms = Math.max(1, Math.min(4, Number(h.rooms || getRoomsForNightKey(k)) || 1));
            const roomPart = ` · ${rooms}객실`;
            const stayPart = Number(h.stayNightsCount) >= 2 && k !== "all" ? ` · ${h.stayNightsCount}연박 균등배분` : "";
            const basisPart = h.roomBasis ? ` (${escapeHtml(h.roomBasis)})` : "";
            const pricePart =
              h.price !== null && h.price !== undefined ? ` · ${formatCurrency(h.price)}` : "";
            return `<li><strong>${label}${roomPart}${stayPart}</strong>: ${escapeHtml(h.name)} (${escapeHtml(h.parkingLabel || "")}${basisPart}${pricePart})</li>`;
          })
          .join("")}</ul>`
      : "<p>확정 숙소 없음</p>";

    const weatherHtml = state.weather?.overallSummary
      ? `<div class="box"><h3>🌤️ 예상 날씨 &amp; 옷차림</h3><p>${escapeHtml(state.weather.overallSummary)}</p><p>👔 ${escapeHtml(state.weather.outfitGuide || "")}</p></div>`
      : "";

    const daysHtml = dayEntries
      .map((entry) => {
        const itemsHtml = entry.items
          .map((it, idx) => {
            const payBadge =
              it.paymentType === "cash_only"
                ? `<span class="badge cash">💵 현금 필수</span>`
                : it.paymentType === "cash_preferred"
                  ? `<span class="badge pref">💴 현금 권장</span>`
                  : `<span class="badge card">💳 카드 가능</span>`;
            const admCost = Number(it.estimatedAdmissionPerPersonKRW) || 0;
            const admNote = String(it.admissionNote || "").trim();
            const hasRestOpts = Array.isArray(it.restaurantOptions) && it.restaurantOptions.length > 0;
            const admBadge =
              admCost > 0
                ? ` <span class="badge adm">🎟️ 입장료 1인 약 ${Math.round(admCost).toLocaleString("ko-KR")}원</span>`
                : !hasRestOpts && admNote.includes("무료")
                  ? ` <span class="badge free">🆓 무료 입장</span>`
                  : "";
            const transit = idx > 0 && it.transitFromPrev ? `<div class="transit">${escapeHtml(it.transitFromPrev)}</div>` : "";
            const q = encodeURIComponent(resolveScheduleMapQuery(it));
            const mapLink =
              currentMode === "domestic"
                ? `<a href="https://map.naver.com/p/search/${q}" target="_blank">네이버지도</a> · <a href="https://map.kakao.com/link/search/${q}" target="_blank">카카오맵</a>`
                : `<a href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank">구글지도</a>`;
            const restHtml =
              hasRestOpts
                ? `<div class="rest">🍽️ 대안: ${it.restaurantOptions
                    .map((r) => `${r.rank}순위 ${escapeHtml(r.name)} (${escapeHtml(r.priceNote || "")})`)
                    .join(" / ")}</div>`
                : "";
            return `${transit}<div class="item"><div class="row"><strong>${escapeHtml(it.time || "미정")} · ${escapeHtml(it.place)}</strong> ${payBadge}${admBadge}</div><div class="meta">${escapeHtml(it.memo || "")} ${it.hoursInfo ? `| 🕒 ${escapeHtml(it.hoursInfo)}` : ""} | ${mapLink}</div>${restHtml}</div>`;
          })
          .join("");
        return `<section class="day-card"><h3>Day ${entry.day}</h3>${itemsHtml}</section>`;
      })
      .join("");

    const expensesHtml = state.expenses
      .map((e) => `<li><span>[${escapeHtml(inferExpenseCategory(e))}] ${escapeHtml(e.title)}</span><strong>${formatCurrency(e.amount)}</strong></li>`)
      .join("");

    const defaultRooms = getDefaultRooms();
    const heroRoomsText = defaultRooms >= 2 ? ` · 기본 ${defaultRooms}객실` : "";
    const htmlDoc = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(title)}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,'Noto Sans KR',sans-serif;background:#f7f8fa;color:#191f28;margin:0;padding:16px;line-height:1.5}.wrap{max-width:680px;margin:0 auto}.hero{background:#1f6f78;color:#fff;padding:18px;border-radius:14px;margin-bottom:14px}.hero h1{margin:0 0 6px;font-size:20px}.box,.day-card{background:#fff;border:1px solid #e5e8eb;border-radius:12px;padding:14px;margin-bottom:12px}h3{margin:0 0 8px;font-size:16px;color:#1f6f78}.item{padding:9px 0;border-top:1px solid #f0f2f5}.item:first-child{border-top:none}.transit{font-size:12px;color:#4e5968;background:#f3f5f8;padding:3px 10px;border-radius:99px;display:inline-block;margin:4px 0}.badge{font-size:11px;padding:2px 7px;border-radius:99px;font-weight:700;display:inline-block;margin:2px 2px 2px 0}.badge.cash{background:#fef2f2;color:#b91c1c}.badge.pref{background:#fffbeb;color:#b45309}.badge.card{background:#f0fdf4;color:#15803d}.badge.adm{background:#f5f3ff;color:#6d28d9}.badge.free{background:#ecfeff;color:#0e7490}.meta,.rest{font-size:12.5px;color:#4e5968;margin-top:3px}.exp-list{list-style:none;padding:0;margin:8px 0 0}.exp-list li{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #f2f4f6;font-size:13.5px}img{max-width:100%;border-radius:10px;display:block}</style></head><body><div class="wrap"><div class="hero"><h1>${escapeHtml(title)}</h1><div>📅 ${escapeHtml(state.startDate || "미정")} ~ ${escapeHtml(state.endDate || "미정")} · 성인 ${adults}명${escapeHtml(heroRoomsText)}</div></div><div class="box"><h3>🚆 이동수단 &amp; 🏨 숙소</h3>${transportHtml}${rentalHtml}${hotelsHtml}</div>${weatherHtml}${visualDataUrl ? `<div class="box"><h3>🎨 일정 시각화 지도</h3><img src="${visualDataUrl}" alt="일정 시각화"></div>` : ""}${daysHtml}<div class="box"><h3>💰 경비 및 필요 현금 요약</h3><p>총 예상 경비: <strong>${formatCurrency(totalExpense)}</strong> (1인 약 ${formatCurrency(Math.round(totalExpense / adults))})</p><p>💵 권장 준비 현금(15% 예비비 포함): <strong>${formatCurrency(cashInfo.totalKRW)}</strong>${escapeHtml(foreignCashText)}</p><ul class="exp-list">${expensesHtml}</ul></div></div></body></html>`;

    const blob = new Blob([htmlDoc], { type: "text/html;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeFile = title.replace(/[\\/:*?"<>|]/g, "").trim() || "travel-plan";
    a.href = url;
    a.download = `${safeFile}_모바일일정표.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("모바일 단일 HTML 일정표가 저장되었습니다!");
  });

  el.copyKakaoSummaryBtn.addEventListener("click", async () => {
    const title = (state.title || `${getWeatherTargetCity() || "여행"} 일정`).trim();
    const adults = getCurrentAdults();
    const totalExpense = state.expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const cashInfo = computeCashCalcSnapshot();
    const lines = [];
    lines.push(`✈️ [${title}]`);
    lines.push(`📅 기간: ${state.startDate || "미정"} ~ ${state.endDate || "미정"} (성인 ${adults}명)`);
    if (currentMode === "overseas" && state.flight.confirmed) {
      lines.push(`🛫 항공: ${state.flight.airline || "확정"} (${state.flight.outboundTime || "-"} / ${state.flight.inboundTime || "-"})`);
    } else if (currentMode === "domestic" && state.domesticTransport.confirmed) {
      lines.push(`🚆 이동: ${state.domesticTransport.title || "확정"}`);
    }
    if (state.rentalCar?.confirmed) {
      const rc = state.rentalCar.confirmed;
      const fuelAmt = Math.max(0, Math.round(Number(rc.estimatedFuelKRW) || 0));
      const fuelNote =
        fuelAmt > 0
          ? ` + ⛽ 유류비 약 ${formatCurrency(fuelAmt)}${rc.includeFuelInExpenses === false ? " (경비 미포함)" : ""}`
          : "";
      lines.push(`🚗 렌트카: ${rc.carModelExample} (${formatCurrency(rc.estimatedTotalKRW)}${fuelNote})`);
    }
    const hotelEntries = Object.entries(state.hotels?.confirmedByKey || {}).filter(([, h]) => h && h.name);
    if (hotelEntries.length > 0) {
      lines.push(`🏨 숙소: ${hotelEntries.map(([k, h]) => `${k === "all" ? "전체" : `${k}박`} ${h.name}`).join(" / ")}`);
    }
    if (state.weather?.overallSummary) {
      lines.push(`🌤️ 날씨: ${state.weather.overallSummary}`);
    }
    const dayEntries = getSortedDayEntries();
    dayEntries.forEach((entry) => {
      const spots = entry.items.map((it) => `${it.time ? it.time + " " : ""}${it.place}${it.paymentType === "cash_only" ? "(현금필수)" : ""}`).join(" → ");
      lines.push(`📍 Day ${entry.day}: ${spots}`);
    });
    lines.push(`💰 총 경비: ${formatCurrency(totalExpense)} (1인 약 ${formatCurrency(Math.round(totalExpense / adults))})`);
    lines.push(`💵 필요 현금(예비비 포함): ${formatCurrency(cashInfo.totalKRW)}${currentMode === "overseas" ? ` (약 ${formatForeignBadgeAmount(convertKRWToCurrency(cashInfo.totalKRW, cashInfo.targetCurrency), cashInfo.targetCurrency)} ${cashInfo.targetCurrency})` : ""}`);

    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast("카카오톡 공유용 일정·경비 요약이 클립보드에 복사되었습니다!");
  });

  el.exportArchiveBackupBtn.addEventListener("click", () => {
    saveState();
    const storage = {};
    try {
      Object.keys(localStorage).forEach((key) => {
        if (isDeviceLocalKey(key)) return;
        const val = localStorage.getItem(key);
        if (val !== null) {
          storage[key] = val;
        }
      });
    } catch {
      // ignore storage read errors
    }
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      storage,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `travel-planner-backup-${toIsoDate(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("전체 여행 데이터 및 보관함 백업 파일(.json)이 저장되었습니다.");
  });

  el.importArchiveBackupBtn.addEventListener("click", () => {
    el.importArchiveBackupInput.click();
  });

  el.importArchiveBackupInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const isV2 = Boolean(parsed && typeof parsed === "object" && parsed.storage && typeof parsed.storage === "object" && !Array.isArray(parsed.storage));
      const isV1 = Boolean(parsed && typeof parsed === "object" && (parsed.drafts || Array.isArray(parsed.archiveTrips)));
      if (!isV2 && !isV1) {
        throw new Error("올바른 여행 플래너 백업 JSON 파일이 아닙니다.");
      }

      window.__isRestoring = true;
      clearTimeout(saveToastTimer);

      // 기존 여행 관련 localStorage 데이터를 모두 제거 (방 설정 및 인증 토큰 유지)
      clearTripLocalStorageKeys();

      if (isV2) {
        Object.entries(parsed.storage).forEach(([key, val]) => {
          if (!key || isDeviceLocalKey(key) || val === null || val === undefined) return;
          const strVal = typeof val === "string" ? val : JSON.stringify(val);
          try {
            localStorage.setItem(key, strVal);
          } catch {
            // 용량 초과 시 Base64 시각화 이미지 데이터만 덜어내고 나머지 일정 데이터 보존
            try {
              const obj = JSON.parse(strVal);
              if (Array.isArray(obj)) {
                const slim = obj.map((t) =>
                  t?.snapshot?.visual?.imageDataUrl
                    ? { ...t, snapshot: { ...t.snapshot, visual: { ...t.snapshot.visual, imageDataUrl: "" } } }
                    : t
                );
                localStorage.setItem(key, JSON.stringify(slim));
              } else if (obj?.visual?.imageDataUrl) {
                obj.visual.imageDataUrl = "";
                localStorage.setItem(key, JSON.stringify(obj));
              }
            } catch {
              // ignore unrecoverable single-key quota errors
            }
          }
        });
      } else {
        // 구버전(version: 1) 백업 파일 호환 복원
        if (parsed.drafts?.overseas) {
          localStorage.setItem(
            getDraftStorageKey("overseas"),
            JSON.stringify(normalizeLoadedState(parsed.drafts.overseas, "overseas"))
          );
        }
        if (parsed.drafts?.domestic) {
          localStorage.setItem(
            getDraftStorageKey("domestic"),
            JSON.stringify(normalizeLoadedState(parsed.drafts.domestic, "domestic"))
          );
        }
        if (Array.isArray(parsed.archiveTrips)) {
          const restoredArchive = parsed.archiveTrips.map((t) => ({
            ...t,
            mode: t.mode === "domestic" ? "domestic" : "overseas",
            snapshot: normalizeLoadedState(t.snapshot, t.mode === "domestic" ? "domestic" : "overseas"),
          }));
          try {
            localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(restoredArchive));
          } catch {
            const slimArchive = restoredArchive.map((t) =>
              t?.snapshot?.visual?.imageDataUrl
                ? { ...t, snapshot: { ...t.snapshot, visual: { ...t.snapshot.visual, imageDataUrl: "" } } }
                : t
            );
            localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(slimArchive));
          }
        }
        if (parsed.activeMode === "domestic" || parsed.activeMode === "overseas") {
          localStorage.setItem(ACTIVE_MODE_KEY, parsed.activeMode);
        }
      }

      window.alert("복원이 완료되었습니다.");
      window.location.reload();
    } catch (err) {
      window.__isRestoring = false;
      window.alert(err.message || "백업 파일을 읽는 중 오류가 발생했습니다.");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!el.visualLightboxModal.hidden) closeLightbox();
    else if (el.roomSyncModal && !el.roomSyncModal.hidden) closeRoomSyncModal();
    else if (!el.rainyPlanBModal.hidden) closeRainyPlanBModal();
    else if (!el.courseMapModal.hidden) closeCourseMapModal();
    else if (!el.saveTripModal.hidden) closeSaveTripModal();
    else if (!el.archiveModal.hidden) closeArchiveModal();
  });

  // 데이터 초기화
  el.resetDataBtn.addEventListener("click", () => {
    const ok = window.confirm("현재 모드의 여행 정보, 일정, 준비물, 경비 내역을 초기화할까요? (보관함에 저장된 일정은 유지됩니다.)");
    if (!ok) return;
    try {
      localStorage.removeItem(getDraftStorageKey(currentMode));
      if (currentMode === "overseas") {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    state = defaultState(currentMode);
    resetTransientUiState();
    el.tripTitle.value = "";
    el.startDate.value = "";
    el.endDate.value = "";
    el.startDate.defaultValue = "";
    el.endDate.defaultValue = "";
    renderAll();
    hasLocalEditSinceLoad = true;
    setLocalUpdatedAt(new Date().toISOString());
    scheduleCloudSync();
  });

  if (el.cloudPullBtn) {
    el.cloudPullBtn.addEventListener("click", () => {
      pullFromCloud({ manual: true });
    });
  }

  if (el.openRoomModalBtn) {
    el.openRoomModalBtn.addEventListener("click", () => openRoomSyncModal());
  }
  if (el.closeRoomModalBtn) {
    el.closeRoomModalBtn.addEventListener("click", closeRoomSyncModal);
  }
  if (el.roomSyncModal) {
    el.roomSyncModal.addEventListener("click", (e) => {
      if (e.target === el.roomSyncModal) closeRoomSyncModal();
    });
  }

  if (el.roomEnterForm) {
    el.roomEnterForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      showHint(el.roomModalHint, "");
      if (window.location.protocol === "file:") {
        showHint(el.roomModalHint, "방 동기화는 로컬 또는 배포 서버 실행 시 이용할 수 있습니다.");
        return;
      }
      const targetRoomId = String(el.roomIdInput?.value || "").trim().slice(0, 50) || "default";
      const targetPassword = String(el.roomPasswordInput?.value || "");

      if (el.applyRoomSyncBtn) {
        el.applyRoomSyncBtn.disabled = true;
        el.applyRoomSyncBtn.textContent = "확인 중...";
      }

      try {
        const res = await fetch(`/api/cloud-sync?roomId=${encodeURIComponent(targetRoomId)}`, {
          headers: buildApiAuthHeaders({
            "x-room-password": targetPassword,
          }),
        });
        const data = await res.json();

        if (res.status === 401) {
          showHint(el.roomModalHint, data.message || data.error || "먼저 사이트 접속 비밀번호 인증이 필요합니다.");
          return;
        }

        if (res.status === 403 || data.code === "ROOM_AUTH_FAILED") {
          showHint(el.roomModalHint, "방 비밀번호가 일치하지 않습니다. 올바른 비밀번호를 입력해 주세요.");
          if (targetRoomId === getSyncRoomId()) {
            setCloudSyncStatus("locked", "🔒 방 잠금 오류", data.message || "");
          }
          el.roomPasswordInput?.focus();
          el.roomPasswordInput?.select();
          return;
        }

        if (!res.ok) {
          throw new Error(data.message || data.error || "방 정보를 불러오지 못했습니다.");
        }

        if (!data.configured) {
          showHint(el.roomModalHint, data.message || "Supabase 환경변수가 설정되지 않아 클라우드 방에 연결할 수 없습니다.");
          return;
        }

        if (data.isNewRoom) {
          const moveCurrent = window.confirm(
            "새 방입니다. 현재 화면의 일정을 이 방으로 옮겨 저장할까요? (취소를 누르면 빈 일정표로 새로 시작합니다)"
          );
          clearTimeout(cloudSyncTimer);
          setSyncRoomId(targetRoomId);
          setSyncRoomPassword(targetPassword);
          renderRoomLabel();

          if (!moveCurrent) {
            isApplyingCloudSync = true;
            try {
              clearTripLocalStorageKeys();
              currentMode = "overseas";
              archiveTrips = [];
              state = defaultState("overseas");
              setLocalUpdatedAt(new Date().toISOString());
              resetTransientUiState();
              renderAll();
              renderArchiveList();
            } finally {
              isApplyingCloudSync = false;
            }
          } else {
            saveState();
          }

          const pushRes = await pushToCloud({
            targetRoomId,
            targetPassword,
            newPassword: targetPassword,
          });
          closeRoomSyncModal();
          if (pushRes.ok) {
            showToast(
              moveCurrent
                ? `'${targetRoomId}' 새 방에 현재 일정을 저장했습니다.`
                : `'${targetRoomId}' 새 방에서 빈 일정표로 시작합니다.`
            );
          }
          return;
        }

        // 기존 방 데이터 정상 조회 -> 방 정보 저장 및 즉시 화면 복원
        clearTimeout(cloudSyncTimer);
        setSyncRoomId(targetRoomId);
        setSyncRoomPassword(targetPassword);
        renderRoomLabel();

        if (data.payload) {
          applyCloudStoragePayload(data.payload, data.updated_at);
        }
        setCloudSyncStatus("synced", "☁️ 클라우드 동기화됨");
        closeRoomSyncModal();
        showToast(`'${targetRoomId}' 방의 일정을 불러왔습니다!`);
      } catch (err) {
        showHint(el.roomModalHint, err.message || "방 연결 중 오류가 발생했습니다.");
      } finally {
        if (el.applyRoomSyncBtn) {
          el.applyRoomSyncBtn.disabled = false;
          el.applyRoomSyncBtn.textContent = "🔄 적용 및 불러오기";
        }
      }
    });
  }

  if (el.changeRoomPasswordBtn) {
    el.changeRoomPasswordBtn.addEventListener("click", async () => {
      showHint(el.roomPasswordChangeHint, "");
      if (window.location.protocol === "file:") {
        showHint(el.roomPasswordChangeHint, "로컬 또는 배포 서버 실행 시 변경할 수 있습니다.");
        return;
      }
      const roomId = getSyncRoomId();
      const oldPassword = getSyncRoomPassword();
      const newPassword = String(el.newRoomPasswordInput?.value || "");

      el.changeRoomPasswordBtn.disabled = true;
      el.changeRoomPasswordBtn.textContent = "변경 중...";
      try {
        const res = await pushToCloud({
          targetRoomId: roomId,
          targetPassword: oldPassword,
          newPassword,
        });
        if (res.status === 403) {
          el.roomPasswordChangeHint.classList.add("error-hint");
          showHint(
            el.roomPasswordChangeHint,
            "현재 방의 기존 비밀번호가 일치하지 않습니다. 먼저 위에서 올바른 비밀번호로 입장해 주세요."
          );
          return;
        }
        if (!res.ok) {
          el.roomPasswordChangeHint.classList.add("error-hint");
          showHint(el.roomPasswordChangeHint, "비밀번호 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.");
          return;
        }

        setSyncRoomPassword(newPassword);
        if (el.roomPasswordInput) el.roomPasswordInput.value = newPassword;
        if (el.newRoomPasswordInput) el.newRoomPasswordInput.value = "";
        el.roomPasswordChangeHint.classList.remove("error-hint");
        showHint(
          el.roomPasswordChangeHint,
          newPassword
            ? `'${roomId}' 방의 비밀번호가 설정/변경되었습니다.`
            : `'${roomId}' 방의 비밀번호 잠금이 해제되었습니다.`
        );
        showToast(newPassword ? "방 비밀번호가 변경되었습니다." : "방 비밀번호 잠금이 해제되었습니다.");
      } finally {
        el.changeRoomPasswordBtn.disabled = false;
        el.changeRoomPasswordBtn.textContent = "🔐 현재 방 비밀번호 변경";
      }
    });
  }

  if (el.appLockForm) {
    el.appLockForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      showHint(el.appLockError, "");
      const password = String(el.appLockPasswordInput?.value || "");
      if (!password) {
        showHint(el.appLockError, "비밀번호를 입력해 주세요.");
        el.appLockPasswordInput?.focus();
        return;
      }
      if (el.appLockSubmitBtn) {
        el.appLockSubmitBtn.disabled = true;
        el.appLockSubmitBtn.textContent = "확인 중...";
      }
      try {
        const res = await fetch("/api/verify-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "비밀번호가 올바르지 않습니다.");
        }
        setStoredAuthToken(data.token || "");
        closeAppLockModal();
        showToast("비밀번호 인증이 완료되었습니다!");
        initialCloudSyncDone = true;
        await pullFromCloud({ manual: false });
        if (hasLocalEditSinceLoad) {
          scheduleCloudSync();
        }
      } catch (err) {
        showHint(el.appLockError, err.message || "비밀번호 확인에 실패했습니다.");
        el.appLockPasswordInput?.focus();
        el.appLockPasswordInput?.select();
      } finally {
        if (el.appLockSubmitBtn) {
          el.appLockSubmitBtn.disabled = false;
          el.appLockSubmitBtn.textContent = "잠금 해제";
        }
      }
    });
  }

  // 초기 렌더링 및 브라우저 폼 자동복원 방지
  renderAll();
  checkAppAuthLock();
  window.addEventListener("beforeunload", () => {
    if (window.__isRestoring || isApplyingCloudSync || !hasLocalEditSinceLoad) return;
    saveState();
  });
  window.addEventListener("pageshow", () => {
    if (window.__isRestoring) return;
    archiveTrips = loadArchiveTrips();
    state = loadState(currentMode);
    renderAll();
    checkAppAuthLock();
  });
})();
