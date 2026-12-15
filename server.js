require("dotenv").config();

const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { GoogleGenAI, Type } = require("@google/genai");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const ITINERARY_MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash"];
const NANO_BANANA_MODELS = ["gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"];

function resolveGeminiThinkingLevel(modelName) {
  if (modelName === "gemini-3.8-flash") {
    return "medium";
  }
  const raw = String(process.env.GEMINI_THINKING_LEVEL || "").trim().toLowerCase();
  if (raw === "low" || raw === "medium" || raw === "high") {
    return raw;
  }
  return "medium";
}

function formatUsedModelLabel(modelName, thinkingLevel = "") {
  const cleanModel = String(modelName || "").trim();
  if (!cleanModel) return "";
  const cleanLevel = String(thinkingLevel || "").trim().toLowerCase();
  if (cleanLevel && cleanLevel !== "none" && cleanLevel !== "default") {
    return `${cleanModel} (${cleanLevel})`;
  }
  return cleanModel;
}

async function generateJsonWithGeminiModels(
  ai,
  {
    models = ITINERARY_MODELS,
    contents,
    useSearchTool = false,
    responseSchema = null,
    temperature = 0.2,
    timeoutMs = 75000,
    logTag = "Gemini AI",
    validate = null,
  }
) {
  let lastError = null;
  const primaryModel = Array.isArray(models) && models.length > 0 ? models[0] : "";

  const invokeModel = async (modelName, withSearch) => {
    const thinkingLevel = resolveGeminiThinkingLevel(modelName);
    const baseConfig = withSearch
      ? { tools: [{ googleSearch: {} }], temperature }
      : {
          responseMimeType: "application/json",
          ...(responseSchema ? { responseSchema } : {}),
          temperature,
        };

    const runWithTimeout = (cfg) => {
      let timerId = null;
      return Promise.race([
        ai.models.generateContent({ model: modelName, contents, config: cfg }),
        new Promise((_, reject) => {
          timerId = setTimeout(() => {
            reject(new Error(`${modelName} 응답 시간 초과 (${Math.round(timeoutMs / 1000)}초)`));
          }, timeoutMs);
        }),
      ]).finally(() => {
        if (timerId) clearTimeout(timerId);
      });
    };

    try {
      const response = await runWithTimeout({
        ...baseConfig,
        thinkingConfig: { thinkingLevel },
      });
      return { response, thinkingLevelUsed: thinkingLevel };
    } catch (err) {
      const msg = String(err?.message || "");
      if (/thinkingConfig|thinking_level|thinkingLevel/i.test(msg) && err?.status === 400) {
        console.warn(`[${logTag}] ${modelName} thinkingConfig 미지원 응답으로 제외 재시도`);
        const response = await runWithTimeout(baseConfig);
        return { response, thinkingLevelUsed: "none" };
      }
      throw err;
    }
  };

  const modes = useSearchTool ? [true, false] : [false];
  for (const withSearch of modes) {
    for (const modelName of models) {
      try {
        const lvl = resolveGeminiThinkingLevel(modelName);
        console.log(
          `[${logTag}] ${withSearch ? "Grounding" : "JSON"} 호출 시도: ${modelName} (thinkingLevel=${lvl})`
        );
        const { response, thinkingLevelUsed } = await invokeModel(modelName, withSearch);
        const parsed = extractJsonFromText(response.text, logTag);
        if (typeof validate === "function" && !validate(parsed)) {
          throw new Error(`${logTag} 응답 JSON 유효성 검사에 실패했습니다.`);
        }
        const fallbackUsed = Boolean(primaryModel && modelName !== primaryModel);
        const usedModel = formatUsedModelLabel(modelName, thinkingLevelUsed);
        console.log(
          `[${logTag}] 응답 완료 - 사용 모델: ${modelName}${fallbackUsed ? ` (폴백: ${primaryModel} -> ${modelName})` : ""}, thinkingLevel: ${thinkingLevelUsed}, 방식: ${withSearch ? "Grounding" : "JSON"}`
        );
        return {
          parsed,
          modelUsed: modelName,
          thinkingLevel: thinkingLevelUsed,
          usedModel,
          fallbackUsed,
          groundedUsed: withSearch,
        };
      } catch (err) {
        console.warn(
          `[${logTag}] ${withSearch ? "Grounding" : "JSON"} ${modelName} 실패:`,
          err.message
        );
        lastError = err;
      }
    }
  }

  throw lastError || new Error(`${logTag} AI 모델 호출에 실패했습니다.`);
}
const GENERATED_VISUALS_DIR = path.join(__dirname, "generated-visuals");

const rawSupabaseUrl = String(process.env.SUPABASE_URL || "").trim();
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
const supabaseKey = String(
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ""
).trim();
const supabase =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

function formatSupabaseErrorDetail(err, fallbackMsg) {
  if (!err) return fallbackMsg;
  const parts = [];
  if (err.message) parts.push(String(err.message));
  if (err.details && !String(err.message || "").includes(String(err.details))) {
    parts.push(String(err.details));
  }
  if (err.hint) parts.push(`힌트: ${err.hint}`);
  return parts.length > 0 ? parts.join(" · ") : fallbackMsg;
}

function getSupabaseNotConfiguredMessage() {
  const missing = [];
  if (!supabaseUrl) missing.push("SUPABASE_URL");
  if (!supabaseKey) missing.push("SUPABASE_SECRET_KEY");
  return `Supabase 환경변수(${missing.join(", ") || "설정"})가 비어 있어 로컬 저장 모드로 동작 중입니다.`;
}

fs.mkdirSync(GENERATED_VISUALS_DIR, { recursive: true });

app.use(express.json({ limit: "50mb" }));
app.use("/generated-visuals", express.static(GENERATED_VISUALS_DIR));
app.use(express.static(__dirname));

function getAppPassword() {
  const raw = process.env.APP_PASSWORD;
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : "";
}

function computeAuthToken(password) {
  return crypto
    .createHmac("sha256", String(password || ""))
    .update("travel-planner-auth-v1")
    .digest("hex");
}

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRequestAuthToken(req) {
  const headerToken = req.get("x-app-auth-token");
  if (headerToken) return String(headerToken).trim();
  const authHeader = req.get("authorization") || "";
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

function isValidAuthToken(token, expectedPwd) {
  if (!expectedPwd) return true;
  if (!token) return false;
  return timingSafeStringEqual(token, computeAuthToken(expectedPwd));
}

app.get("/api/auth-status", (req, res) => {
  const expectedPwd = getAppPassword();
  const lockEnabled = Boolean(expectedPwd);
  const authenticated = !lockEnabled || isValidAuthToken(getRequestAuthToken(req), expectedPwd);
  return res.json({ ok: true, lockEnabled, authenticated });
});

app.post("/api/verify-password", (req, res) => {
  const expectedPwd = getAppPassword();
  if (!expectedPwd) {
    return res.json({ ok: true, lockEnabled: false, token: "" });
  }
  const inputPwd = String(req.body?.password || "");
  if (!timingSafeStringEqual(inputPwd, expectedPwd)) {
    return res.status(401).json({
      ok: false,
      lockEnabled: true,
      error: "비밀번호가 올바르지 않습니다.",
    });
  }
  return res.json({
    ok: true,
    lockEnabled: true,
    token: computeAuthToken(expectedPwd),
  });
});

app.use("/api", (req, res, next) => {
  if (req.path === "/auth-status" || req.path === "/verify-password") {
    return next();
  }
  const expectedPwd = getAppPassword();
  if (!expectedPwd) return next();
  if (isValidAuthToken(getRequestAuthToken(req), expectedPwd)) {
    return next();
  }
  return res.status(401).json({
    ok: false,
    authRequired: true,
    error: "접속 비밀번호 인증이 필요합니다.",
    message: "접속 비밀번호 인증이 필요합니다.",
  });
});

function extractTimeHHMM(rawTime) {
  if (!rawTime || typeof rawTime !== "string") return "";
  const match = rawTime.match(/(\d{2}:\d{2})/);
  return match ? match[1] : "";
}

function formatDurationKo(minutes) {
  const num = Number(minutes);
  if (!num || Number.isNaN(num) || num <= 0) return "";
  const h = Math.floor(num / 60);
  const m = num % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== "string") return null;
  const match = hhmm.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function extractDatePart(rawTime) {
  if (!rawTime || typeof rawTime !== "string") return "";
  const match = rawTime.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function classifyReturnArrival(arrMinutes, arrivesNextDay) {
  if (arrMinutes === null || arrMinutes === undefined) return "unknown";
  if (arrivesNextDay || arrMinutes < 6 * 60) return "overnight_dawn";
  if (arrMinutes < 22 * 60) return "before_22";
  if (arrMinutes <= 23 * 60) return "late_22_23";
  return "late_after_23";
}

function getWorkdayReturnTier(leg) {
  const cls = classifyReturnArrival(leg.arrMinutes, leg.arrivesNextDay);
  if (cls === "before_22" && leg.arrMinutes >= 16 * 60 && leg.arrMinutes <= 21 * 60) return 0;
  if (cls === "before_22") return 1;
  if (cls === "late_22_23") return 2;
  if (cls === "unknown") return 3;
  return 4; // late_after_23 or overnight_dawn
}

function parseLegSummary(flightOption) {
  const legs = Array.isArray(flightOption.flights) ? flightOption.flights : [];
  if (legs.length === 0) return null;

  const firstLeg = legs[0];
  const lastLeg = legs[legs.length - 1];
  const rawDep = firstLeg.departure_airport?.time || "";
  const rawArr = lastLeg.arrival_airport?.time || "";
  const depTime = extractTimeHHMM(rawDep);
  const arrTime = extractTimeHHMM(rawArr);
  const depDate = extractDatePart(rawDep);
  const arrDate = extractDatePart(rawArr);
  const depMinutes = parseTimeToMinutes(depTime);
  const arrMinutes = parseTimeToMinutes(arrTime);
  const arrivesNextDay = Boolean(
    (depDate && arrDate && arrDate > depDate) ||
    (!depDate && depMinutes !== null && arrMinutes !== null && arrMinutes < depMinutes)
  );
  const timeRange = depTime && arrTime ? `${depTime} → ${arrTime}${arrivesNextDay ? " (+1)" : ""}` : "";

  const airlines = [...new Set(legs.map((l) => l.airline).filter(Boolean))];
  const airline = airlines.join(" / ") || "항공사 정보 없음";
  const stopsCount = Math.max(0, legs.length - 1);
  const durationMin = Number(flightOption.total_duration) || legs.reduce((s, l) => s + (Number(l.duration) || 0), 0);
  const price = typeof flightOption.price === "number" ? flightOption.price : Number(flightOption.price) || null;

  return {
    airline,
    timeRange,
    depMinutes,
    arrMinutes,
    arrivesNextDay,
    stopsCount,
    durationMin,
    price,
    departureToken: flightOption.departure_token || "",
  };
}

function extractIataCode(rawValue) {
  if (typeof rawValue !== "string") return "";
  const trimmed = rawValue.trim();
  const leadingMatch = trimmed.match(/^([A-Za-z]{3})(?:\b|\s|-|$)/);
  if (leadingMatch) return leadingMatch[1].toUpperCase();
  const parenMatch = trimmed.match(/\(([A-Za-z]{3})\)/);
  return parenMatch ? parenMatch[1].toUpperCase() : "";
}

function isNoResultsError(message) {
  if (!message || typeof message !== "string") return false;
  return /hasn't returned any results|no results/i.test(message);
}

async function fetchSerpApiFlights(params) {
  const url = new URL("https://serpapi.com/search.json");
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const logParams = {
    engine: params.engine,
    departure_id: params.departure_id,
    arrival_id: params.arrival_id,
    outbound_date: params.outbound_date,
    return_date: params.return_date,
    adults: params.adults,
    type: params.type,
    currency: params.currency,
    deep_search: params.deep_search,
    hl: params.hl,
    gl: params.gl,
  };
  if (params.departure_token) {
    logParams.departure_token = "(2차 귀국편 조회)";
  }
  console.log("[SerpApi] 요청 파라미터:", JSON.stringify(logParams));

  const res = await fetch(url.toString());
  const data = await res.json();

  if (data && data.error && isNoResultsError(data.error)) {
    console.warn("[SerpApi] 조회 결과 없음:", data.error);
    return { best_flights: [], other_flights: [], _emptyMessage: data.error };
  }

  if (!res.ok || data.error) {
    throw new Error(data.error || `SerpApi 요청 실패 (HTTP ${res.status})`);
  }
  return data;
}

function buildFallbackGoogleFlightsUrl({ departureCode, arrivalCode, startDate, endDate, airline, adults }) {
  const airlineParam = encodeURIComponent((airline || "").trim() || "flight");
  return `https://www.google.com/travel/flights?q=Flights+to+${arrivalCode}+from+${departureCode}+on+${startDate}+through+${endDate}+with+${airlineParam}+${adults}+adults&hl=ko&curr=KRW`;
}

async function enrichWithReturnFlights(candidates, baseParams, urlContext) {
  try {
    const topForReturn = candidates.slice(0, 6);
    const results = await Promise.allSettled(
      topForReturn.map(async (cand) => {
        if (!cand.departureToken) return null;
        try {
          const retData = await fetchSerpApiFlights({
            ...baseParams,
            departure_token: cand.departureToken,
          });
          const returnGoogleFlightsUrl = retData.search_metadata?.google_flights_url || "";
          const retOptions = [
            ...(Array.isArray(retData.best_flights) ? retData.best_flights : []),
            ...(Array.isArray(retData.other_flights) ? retData.other_flights : []),
          ];
          if (retOptions.length === 0) {
            return returnGoogleFlightsUrl ? { returnGoogleFlightsUrl } : null;
          }

          // 귀국 다음 날 출근 시 16~21시 / 22시 이전 도착 편 최우선, 그 다음 동일 항공사/직항/최저가 우선
          const parsedReturns = retOptions.map(parseLegSummary).filter(Boolean);
          parsedReturns.sort((a, b) => {
            if (urlContext.nextDayWorkday) {
              const aTier = getWorkdayReturnTier(a);
              const bTier = getWorkdayReturnTier(b);
              if (aTier !== bTier) return aTier - bTier;
            }
            const aSame = a.airline === cand.airline ? 0 : 1;
            const bSame = b.airline === cand.airline ? 0 : 1;
            if (aSame !== bSame) return aSame - bSame;
            if (a.stopsCount !== b.stopsCount) return a.stopsCount - b.stopsCount;
            return (a.price || Infinity) - (b.price || Infinity);
          });

          const bestRet = parsedReturns[0] || {};
          return { ...bestRet, returnGoogleFlightsUrl };
        } catch (err) {
          console.warn(`[SerpApi] 2차 귀국편 조회 실패 (후보 #${cand.id}):`, err.message);
          return null;
        }
      })
    );

    // 항공사별 대표 귀국편 매핑(나머지 후보 보완용)
    const fallbackReturnByAirline = new Map();
    let defaultReturn = null;

    results.forEach((result, idx) => {
      if (result.status === "fulfilled" && result.value) {
        const ret = result.value;
        const cand = topForReturn[idx];
        if (ret.returnGoogleFlightsUrl) {
          cand.returnGoogleFlightsUrl = ret.returnGoogleFlightsUrl;
        }
        if (ret.timeRange) {
          cand.inboundTime = ret.timeRange;
          cand.inboundDurationMin = ret.durationMin || 0;
          cand.inboundStopsCount = ret.stopsCount;
          cand.inboundArrMinutes = ret.arrMinutes;
          cand.inboundArrivesNextDay = Boolean(ret.arrivesNextDay);
          if (ret.price && (!cand.priceKrw || ret.price > 0)) {
            cand.priceKrw = ret.price;
          }
          if (!fallbackReturnByAirline.has(cand.airline)) {
            fallbackReturnByAirline.set(cand.airline, ret);
          }
          if (!defaultReturn) defaultReturn = ret;
        }
      }
    });

    candidates.forEach((cand) => {
      if (!cand.inboundTime) {
        const matched = fallbackReturnByAirline.get(cand.airline) || defaultReturn;
        if (matched && matched.timeRange) {
          cand.inboundTime = matched.timeRange;
          cand.inboundDurationMin = matched.durationMin || 0;
          cand.inboundStopsCount = matched.stopsCount;
          cand.inboundArrMinutes = matched.arrMinutes;
          cand.inboundArrivesNextDay = Boolean(matched.arrivesNextDay);
        }
      }
    });
  } catch (err) {
    console.warn("[SerpApi] 2차 귀국편 조회 전체 예외 발생 (1차 결과로 계속 진행):", err.message);
  }

  return candidates.map((cand) => {
    const inboundTime = cand.inboundTime || "귀국편 선택 필요";
    const inboundDurationMin = cand.inboundDurationMin || 0;
    const inboundStopsCount = cand.inboundStopsCount || 0;

    const totalStops = Math.max(cand.stopsCount, inboundStopsCount);
    const stopLabel = totalStops === 0 ? "직항" : `경유 ${totalStops}회`;
    const outDur = formatDurationKo(cand.outboundDurationMin);
    const inDur = formatDurationKo(inboundDurationMin);
    const durationText = outDur && inDur ? `가는 편 ${outDur} · 오는 편 ${inDur}` : outDur || "소요 시간 정보 없음";

    const googleFlightsUrl =
      cand.returnGoogleFlightsUrl ||
      urlContext.primaryGoogleFlightsUrl ||
      buildFallbackGoogleFlightsUrl({
        departureCode: urlContext.departureCode,
        arrivalCode: urlContext.arrivalCode,
        startDate: urlContext.startDate,
        endDate: urlContext.endDate,
        airline: cand.airline,
        adults: urlContext.adults,
      });

    return {
      id: cand.id,
      airline: cand.airline,
      outboundTime: cand.outboundTime || "시간 정보 없음",
      inboundTime,
      inboundArrMinutes: cand.inboundArrMinutes !== undefined ? cand.inboundArrMinutes : null,
      inboundArrivesNextDay: Boolean(cand.inboundArrivesNextDay),
      outboundDurationMin: cand.outboundDurationMin,
      inboundDurationMin,
      durationText,
      stopsCount: totalStops,
      stopLabel,
      priceKrw: cand.priceKrw,
      googleFlightsUrl,
    };
  });
}

function filterCandidatesForNextDayWorkday(candidates) {
  const before22 = [];
  const late22To23 = [];
  const unknown = [];

  for (const cand of candidates) {
    const cls = classifyReturnArrival(cand.inboundArrMinutes, cand.inboundArrivesNextDay);
    if (cls === "overnight_dawn" || cls === "late_after_23") {
      // 익일 새벽(00:00~05:59, +1일 도착 포함) 및 23시 이후 심야 도착은 무조건 제외
      continue;
    }
    if (cls === "before_22") {
      before22.push(cand);
    } else if (cls === "late_22_23") {
      late22To23.push(cand);
    } else {
      unknown.push(cand);
    }
  }

  let filtered = [...before22];
  if (filtered.length < 5 && late22To23.length > 0) {
    filtered = [...filtered, ...late22To23];
  }
  if (filtered.length < 5 && unknown.length > 0) {
    filtered = [...filtered, ...unknown];
  }
  return filtered;
}

async function rankFlightsWithGemini(ai, tripContext, candidates) {
  const candidatesForPrompt = candidates.map(({ googleFlightsUrl, inboundArrMinutes, inboundArrivesNextDay, ...rest }) => rest);
  const workdayInstruction = tripContext.nextDayWorkday
    ? `\n   - ★ 다음 날 출근 필수 조건: 귀국 다음 날 출근해야 하므로 현지 체류 시간을 늘리려고 늦은 밤 귀국편에 점수를 주지 말고, 한국 도착 시간이 16:00~21:00 사이로 귀가 후 충분한 수면이 가능한 항공편에 높은 일정 적합성 점수를 부여하세요.`
    : "";
  const summaryWorkdayHint = tripContext.nextDayWorkday
    ? `\n- summary 문구에는 "다음 날 출근 일정을 고려해 심야·새벽 도착 편을 제외했습니다." 안내를 자연스럽게 포함하세요.`
    : "";

  const prompt = `당신은 한국인 여행자를 위한 항공권 가성비 전문 분석가입니다.
아래 사용자의 여행 일정 정보와 실제 조회된 왕복 항공편 후보 목록을 분석해, 100점 만점의 '가성비 점수'를 매기고 가장 추천하는 상위 최대 5개(후보가 5개 미만이면 전부)를 1위부터 순서대로 선정해 주세요.

[사용자 여행 정보]
- 노선: ${tripContext.departureCode} → ${tripContext.arrivalCode}
- 여행 기간: ${tripContext.startDate} ~ ${tripContext.endDate} (${tripContext.tripNights}박 ${tripContext.tripDays}일)
- 여행 인원: 성인 ${tripContext.adults}명 (주의: 후보 목록의 priceKrw는 이미 성인 ${tripContext.adults}명 전체 합산 왕복 총액이므로 인원 수를 다시 곱하지 마세요.)
- 귀국 다음 날 출근 여부: ${tripContext.nextDayWorkday ? "예 (출근일 · 심야/새벽 도착 제외, 16:00~21:00 한국 도착 선호)" : "아니오 (휴일 또는 제한 없음)"}
- Day 1 첫 일정 시간: ${tripContext.day1FirstScheduleTime || "등록된 일정 없음"}
- 마지막 날 마지막 일정 시간: ${tripContext.lastDayLastScheduleTime || "등록된 일정 없음"}
- 현재 등록된 경비 총액: ${Number(tripContext.totalExpenses || 0).toLocaleString("ko-KR")}원
- 경비 내역: ${tripContext.expensesSummary || "없음"}

[평가 기준 (총 100점 만점)]
1. 일정 적합성:
   - Day 1 첫 일정이 등록되어 있다면 도착 시간이 첫 일정보다 최소 2시간 이상 여유 있는지 평가하세요.
   - 마지막 날 일정이 등록되어 있다면 귀국편 출발 시간이 마지막 일정 종료 후 여유 있는지 평가하세요.
   - 등록된 일정이 없다면 총 여행 일수 대비 현지 체류 시간을 가장 길게 확보하는 오전 출발 편에 가산점을 주세요.${workdayInstruction}
2. 시간 효율성:
   - 비행 소요 시간과 직항/경유 여부에 따른 이동 피로도를 평가하세요.
3. 가격 합리성:
   - 동일 노선 내 다른 후보 항공편 가격 분포와 기존 경비 예산 대비 왕복 총액(${tripContext.adults}명 합산 기준)의 가성비를 평가하세요.

[조회된 항공편 후보 목록]
${JSON.stringify(candidatesForPrompt, null, 2)}

[응답 형식 규칙]
- 반드시 아래 JSON 스키마만 반환하세요. 마크다운 코드블록 없이 순수 JSON으로 응답하세요.
- candidateId는 반드시 위 후보 목록에 존재하는 id여야 하며 중복 선택하지 마세요.
- reason은 한국어로 정확히 2줄 요약(줄바꿈 \\n 포함, 각 줄은 35~55자 내외로 간결하고 구체적으로)으로 작성하세요.${summaryWorkdayHint}
{
  "summary": "전체 노선 가격·시간대 특징 한 줄 요약",
  "recommendations": [
    {
      "rank": 1,
      "candidateId": 1,
      "score": 94,
      "reason": "첫째 줄: 일정 적합성 및 체류 시간 관점 핵심 요약\\n둘째 줄: 가격 가성비 및 비행 효율성 관점 요약"
    }
  ]
}`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      recommendations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            rank: { type: Type.INTEGER },
            candidateId: { type: Type.INTEGER },
            score: { type: Type.INTEGER },
            reason: { type: Type.STRING },
          },
          required: ["rank", "candidateId", "score", "reason"],
        },
      },
    },
    required: ["summary", "recommendations"],
  };

  const { parsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
    models: ITINERARY_MODELS,
    contents: prompt,
    responseSchema,
    temperature: 0.2,
    timeoutMs: 60000,
    logTag: "Flight AI",
    validate: (json) => Boolean(json && Array.isArray(json.recommendations)),
  });
  return { parsed, modelUsed, thinkingLevel, usedModel };
}

app.post("/api/recommend-flights", async (req, res) => {
  try {
    const serpApiKey = process.env.SERPAPI_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    if (!serpApiKey || !geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 SERPAPI_KEY 또는 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const {
      departureCode = "",
      arrivalCode = "",
      startDate = "",
      endDate = "",
      adults: rawAdults = 1,
      nextDayWorkday: rawNextDayWorkday = false,
      tripNights = 0,
      tripDays = 1,
      day1FirstScheduleTime = "",
      lastDayLastScheduleTime = "",
      expenses = [],
      totalExpenses = 0,
    } = req.body || {};

    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));
    const nextDayWorkday = Boolean(rawNextDayWorkday);
    const dep = extractIataCode(String(departureCode));
    const arr = extractIataCode(String(arrivalCode));

    if (!/^[A-Z]{3}$/.test(dep) || !/^[A-Z]{3}$/.test(arr)) {
      return res.status(400).json({
        ok: false,
        error: "출발 공항과 도착 공항의 3자리 영문 코드를 올바르게 입력해 주세요.",
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return res.status(400).json({
        ok: false,
        error: "출발일과 도착일을 먼저 입력해 주세요.",
      });
    }

    let activeSerpParams = {
      engine: "google_flights",
      departure_id: dep,
      arrival_id: arr,
      outbound_date: startDate,
      return_date: endDate,
      adults,
      type: 1,
      currency: "KRW",
      deep_search: true,
      hl: "ko",
      gl: "kr",
      api_key: serpApiKey,
    };

    let serpData = await fetchSerpApiFlights(activeSerpParams);
    let rawList = [
      ...(Array.isArray(serpData.best_flights) ? serpData.best_flights : []),
      ...(Array.isArray(serpData.other_flights) ? serpData.other_flights : []),
    ];

    if (rawList.length === 0) {
      console.log("[SerpApi] hl=ko, gl=kr 결과가 비어 있어 hl=en, gl=us 조건으로 1회 재시도합니다.");
      activeSerpParams = {
        ...activeSerpParams,
        hl: "en",
        gl: "us",
      };
      serpData = await fetchSerpApiFlights(activeSerpParams);
      rawList = [
        ...(Array.isArray(serpData.best_flights) ? serpData.best_flights : []),
        ...(Array.isArray(serpData.other_flights) ? serpData.other_flights : []),
      ];
    }

    const primaryGoogleFlightsUrl = serpData.search_metadata?.google_flights_url || "";

    const parsedCandidates = rawList
      .slice(0, 15)
      .map((item, idx) => {
        const leg = parseLegSummary(item);
        if (!leg) return null;
        return {
          id: idx + 1,
          airline: leg.airline,
          outboundTime: leg.timeRange,
          outboundDurationMin: leg.durationMin,
          stopsCount: leg.stopsCount,
          priceKrw: leg.price,
          departureToken: leg.departureToken,
          returnGoogleFlightsUrl: "",
          inboundTime: "",
          inboundDurationMin: 0,
          inboundStopsCount: 0,
        };
      })
      .filter((c) => c && c.priceKrw !== null);

    if (parsedCandidates.length === 0) {
      return res.status(404).json({
        ok: false,
        error: "해당 노선·날짜의 구글 항공권 데이터가 없습니다. 위 네이버 항공권이나 스카이스캐너 버튼을 이용해 보세요.",
      });
    }

    const enrichedCandidates = await enrichWithReturnFlights(parsedCandidates, activeSerpParams, {
      primaryGoogleFlightsUrl,
      departureCode: dep,
      arrivalCode: arr,
      startDate,
      endDate,
      adults,
      nextDayWorkday,
    });

    const candidates = nextDayWorkday
      ? filterCandidatesForNextDayWorkday(enrichedCandidates)
      : enrichedCandidates;

    if (candidates.length === 0) {
      return res.status(404).json({
        ok: false,
        error: "다음 날 출근 조건(심야·새벽 도착 제외)에 맞는 항공편이 없습니다. 상단 '다음 날 출근' 토글을 끄고 다시 조회해 보세요.",
      });
    }

    const candidateMap = new Map(candidates.map((c) => [c.id, c]));

    const expensesSummary = Array.isArray(expenses) && expenses.length > 0
      ? expenses.map((e) => `${e.title}: ${Number(e.amount || 0).toLocaleString("ko-KR")}원`).join(", ")
      : "없음";

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed, modelUsed, thinkingLevel, usedModel } = await rankFlightsWithGemini(
      ai,
      {
        departureCode: dep,
        arrivalCode: arr,
        startDate,
        endDate,
        adults,
        nextDayWorkday,
        tripNights,
        tripDays,
        day1FirstScheduleTime,
        lastDayLastScheduleTime,
        totalExpenses,
        expensesSummary,
      },
      candidates
    );

    const usedIds = new Set();
    const recommendations = [];

    for (const rec of parsed.recommendations) {
      const cand = candidateMap.get(Number(rec.candidateId));
      if (!cand || usedIds.has(cand.id)) continue;
      usedIds.add(cand.id);

      const clampedScore = Math.max(0, Math.min(100, Math.round(Number(rec.score) || 80)));
      recommendations.push({
        rank: recommendations.length + 1,
        score: clampedScore,
        airline: cand.airline,
        outboundTime: cand.outboundTime,
        inboundTime: cand.inboundTime,
        durationText: cand.durationText,
        stopLabel: cand.stopLabel,
        priceKrw: cand.priceKrw,
        googleFlightsUrl: cand.googleFlightsUrl,
        reason: String(rec.reason || "").trim(),
      });

      if (recommendations.length >= 5) break;
    }

    let summaryText = String(parsed.summary || "").trim();
    if (nextDayWorkday && !summaryText.includes("심야") && !summaryText.includes("출근")) {
      summaryText = `다음 날 출근 일정을 고려해 심야·새벽 도착 편을 제외했습니다. ${summaryText}`.trim();
    }

    return res.json({
      ok: true,
      adults,
      nextDayWorkday,
      modelUsed,
      thinkingLevel,
      usedModel,
      totalFound: candidates.length,
      summary: summaryText,
      recommendations,
    });
  } catch (err) {
    console.error("[/api/recommend-flights] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "항공권 추천 분석 중 오류가 발생했습니다.",
    });
  }
});

function parseInboundRangeForFilter(inboundTime) {
  if (!inboundTime || typeof inboundTime !== "string") {
    return { arrMinutes: null, arrivesNextDay: false };
  }
  const hasPlusOne = /\+1/.test(inboundTime);
  const times = inboundTime.match(/\d{1,2}:\d{2}/g) || [];
  if (times.length === 0) {
    return { arrMinutes: null, arrivesNextDay: hasPlusOne };
  }
  const normalize = (t) => {
    const [h, m] = t.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };
  const depMin = times.length >= 2 ? normalize(times[0]) : null;
  const arrMin = normalize(times[times.length - 1]);
  const crossesMidnight = depMin !== null && arrMin !== null && arrMin < depMin;
  return {
    arrMinutes: arrMin,
    arrivesNextDay: hasPlusOne || crossesMidnight,
  };
}

async function analyzeScreenshotsWithGemini(ai, tripContext, imageParts) {
  const workdayRule = tripContext.nextDayWorkday
    ? `3. [다음 날 출근 필수 규칙]: 귀국 다음 날 출근해야 합니다. 귀국편 한국 도착 시각이 밤 22:00 이후이거나 익일 새벽(00:00~05:59, +1일 도착 포함)인 심야·밤샘 귀국편은 추천 목록에서 제외(불가피하게 그 외 대안이 전혀 없을 때만 최하위로 크게 감점)하고, 한국 도착 시간이 16:00~21:00 사이로 귀가 후 충분한 수면이 가능한 항공편에 높은 일정 적합성 점수를 부여하세요.`
    : `3. [귀국 시간 규칙]: 귀국 다음 날은 휴일(또는 제한 없음)이므로 현지 체류 시간과 이동 피로도의 균형이 좋은 시간대에 가산점을 주세요.`;

  const summaryWorkdayRule = tripContext.nextDayWorkday
    ? `\n- summary 문구에는 "다음 날 출근 일정을 고려해 심야·새벽 도착 편을 제외했습니다." 안내를 자연스럽게 포함하세요.`
    : "";

  const prompt = `당신은 스카이스캐너·네이버 항공권 등 항공권 검색 화면 스크린샷을 정확히 판독하는 한국인 여행자용 가성비 항공권 분석 전문가입니다.
첨부된 ${imageParts.length}장의 항공권 검색 스크린샷에서 모든 왕복 항공편 정보를 정확히 읽어내고, 아래 사용자 여행 정보와 규칙에 따라 100점 만점 가성비 점수를 매겨 TOP 1~5 추천 목록을 생성해 주세요.

[사용자 여행 정보]
- 노선: ${tripContext.departureCode || "미지정"} → ${tripContext.arrivalCode || "미지정"}
- 여행 기간: ${tripContext.startDate && tripContext.endDate ? `${tripContext.startDate} ~ ${tripContext.endDate} (${tripContext.tripNights}박 ${tripContext.tripDays}일)` : "미지정"}
- 여행 인원: 성인 ${tripContext.adults}명
- 귀국 다음 날 출근 여부: ${tripContext.nextDayWorkday ? "예 (출근일 · 22시 이후/익일 새벽 도착 제외, 16:00~21:00 한국 도착 선호)" : "아니오 (휴일 또는 제한 없음)"}
- Day 1 첫 일정 시간: ${tripContext.day1FirstScheduleTime || "등록된 일정 없음"}
- 마지막 날 마지막 일정 시간: ${tripContext.lastDayLastScheduleTime || "등록된 일정 없음"}
- 현재 등록된 경비 총액: ${Number(tripContext.totalExpenses || 0).toLocaleString("ko-KR")}원
- 경비 내역: ${tripContext.expensesSummary || "없음"}

[필수 분석 규칙]
1. [다중 이미지 통합 및 중복 제거]: 여러 장의 스크린샷에 걸쳐 중복으로 찍힌 동일 항공편(같은 항공사·같은 출도착 시간·같은 가격)은 반드시 하나로 통합하세요.
2. [가격 단위 정확한 판별]: 스크린샷 화면 문맥("1인당", "성인 1명", "총액", "성인 ${tripContext.adults}명 합계" 등)을 정확히 읽어 표시된 가격이 1인 기준인지 전체 인원(${tripContext.adults}명) 합산인지 판별하세요.
   - priceBasis는 화면 가격이 전체 인원 합산이면 "total", 1인당 가격이면 "per_person"으로 표기하세요.
   - totalPrice는 반드시 성인 ${tripContext.adults}명 전체 합산 왕복 총액(원, 정수)으로 계산하고, perPersonPrice는 1인당 왕복 금액(원, 정수)으로 계산하세요. (이미 전체 인원 총액으로 찍힌 가격에 인원 수를 중복 곱셈하지 마세요!)
${workdayRule}
4. [일정·효율·가성비 종합 평가]: Day 1 첫 일정이 있으면 최소 2시간 전 도착 여부, 마지막 날 일정이 있으면 종료 후 여유 출발 여부를 반영하고, 직항/경유 여부, 비행 소요 시간, 가격 합리성을 종합해 100점 만점 점수와 한국어 2줄 추천 이유를 작성하세요.

[응답 형식 규칙]
- 반드시 아래 JSON 스키마만 반환하세요.
- outboundTime, inboundTime은 "09:30 → 11:50" 형식(익일 도착이면 "23:25 → 01:40 (+1)")으로 통일하세요.
- durationText는 "가는 편 1시간 45분 · 오는 편 2시간"처럼 간결하게 작성하세요.
- stopLabel은 "직항" 또는 "경유 1회" 등으로 표기하세요.
- reason은 한국어로 정확히 2줄 요약(줄바꿈 \\n 포함, 각 줄은 35~55자 내외로 간결하고 구체적으로)으로 작성하세요.${summaryWorkdayRule}`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      totalExtractedCount: { type: Type.INTEGER },
      recommendations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            rank: { type: Type.INTEGER },
            score: { type: Type.INTEGER },
            airline: { type: Type.STRING },
            outboundTime: { type: Type.STRING },
            inboundTime: { type: Type.STRING },
            durationText: { type: Type.STRING },
            stopLabel: { type: Type.STRING },
            priceBasis: { type: Type.STRING },
            totalPrice: { type: Type.INTEGER },
            perPersonPrice: { type: Type.INTEGER },
            reason: { type: Type.STRING },
          },
          required: [
            "rank",
            "score",
            "airline",
            "outboundTime",
            "inboundTime",
            "durationText",
            "stopLabel",
            "totalPrice",
            "perPersonPrice",
            "reason",
          ],
        },
      },
    },
    required: ["summary", "recommendations"],
  };

  const contents = [{ text: prompt }, ...imageParts];
  const { parsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
    models: ITINERARY_MODELS,
    contents,
    responseSchema,
    temperature: 0.2,
    timeoutMs: 75000,
    logTag: "Flight Screenshot AI",
    validate: (json) => Boolean(json && Array.isArray(json.recommendations)),
  });
  return { parsed, modelUsed, thinkingLevel, usedModel };
}

app.post("/api/analyze-flight-screenshots", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const {
      images = [],
      departureCode = "",
      arrivalCode = "",
      startDate = "",
      endDate = "",
      adults: rawAdults = 1,
      nextDayWorkday: rawNextDayWorkday = false,
      tripNights = 0,
      tripDays = 1,
      day1FirstScheduleTime = "",
      lastDayLastScheduleTime = "",
      expenses = [],
      totalExpenses = 0,
    } = req.body || {};

    if (!Array.isArray(images) || images.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "분석할 항공권 스크린샷 이미지를 1장 이상 첨부해 주세요.",
      });
    }

    const validImages = images
      .slice(0, 6)
      .map((img) => {
        const mimeType = typeof img?.mimeType === "string" && img.mimeType.startsWith("image/")
          ? img.mimeType
          : "image/png";
        const rawData = typeof img?.data === "string" ? img.data.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim() : "";
        return rawData ? { inlineData: { mimeType, data: rawData } } : null;
      })
      .filter(Boolean);

    if (validImages.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "유효한 이미지 데이터가 없습니다. PNG 또는 JPG 스크린샷을 다시 첨부해 주세요.",
      });
    }

    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));
    const nextDayWorkday = Boolean(rawNextDayWorkday);
    const dep = extractIataCode(String(departureCode));
    const arr = extractIataCode(String(arrivalCode));

    const expensesSummary = Array.isArray(expenses) && expenses.length > 0
      ? expenses.map((e) => `${e.title}: ${Number(e.amount || 0).toLocaleString("ko-KR")}원`).join(", ")
      : "없음";

    console.log("[Screenshot AI] 분석 요청:", JSON.stringify({
      imageCount: validImages.length,
      departureCode: dep || "(미지정)",
      arrivalCode: arr || "(미지정)",
      startDate: startDate || "(미지정)",
      endDate: endDate || "(미지정)",
      adults,
      nextDayWorkday,
    }));

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed, modelUsed, thinkingLevel, usedModel } = await analyzeScreenshotsWithGemini(
      ai,
      {
        departureCode: dep,
        arrivalCode: arr,
        startDate,
        endDate,
        adults,
        nextDayWorkday,
        tripNights,
        tripDays,
        day1FirstScheduleTime,
        lastDayLastScheduleTime,
        totalExpenses,
        expensesSummary,
      },
      validImages
    );

    const seenKeys = new Set();
    const normalizedList = [];

    for (const item of parsed.recommendations) {
      const airline = String(item.airline || "").trim() || "항공사 정보 없음";
      const outboundTime = String(item.outboundTime || "").trim() || "시간 정보 없음";
      const inboundTime = String(item.inboundTime || "").trim() || "귀국편 확인 필요";
      const durationText = String(item.durationText || "").trim() || "소요 시간 정보 없음";
      const stopLabel = String(item.stopLabel || "").trim() || "직항";

      let totalPrice = Number(item.totalPrice);
      let perPersonPrice = Number(item.perPersonPrice);
      if (Number.isNaN(totalPrice) || totalPrice < 0) totalPrice = 0;
      if (Number.isNaN(perPersonPrice) || perPersonPrice < 0) perPersonPrice = 0;

      if (adults === 1) {
        totalPrice = Math.round(totalPrice || perPersonPrice);
        perPersonPrice = totalPrice;
      } else {
        if (totalPrice === 0 && perPersonPrice > 0) {
          totalPrice = Math.round(perPersonPrice * adults);
        } else {
          totalPrice = Math.round(totalPrice);
        }
        if (perPersonPrice === 0 && totalPrice > 0) {
          perPersonPrice = Math.round(totalPrice / adults);
        } else {
          perPersonPrice = Math.round(perPersonPrice);
        }
      }

      const dedupeKey = `${airline.toLowerCase()}|${outboundTime}|${inboundTime}|${totalPrice}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const googleFlightsUrl = dep && arr && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
        ? buildFallbackGoogleFlightsUrl({
            departureCode: dep,
            arrivalCode: arr,
            startDate,
            endDate,
            airline,
            adults,
          })
        : `https://www.google.com/travel/flights?q=${encodeURIComponent(`${airline} flights ${adults} adults`)}&hl=ko&curr=KRW`;

      const { arrMinutes, arrivesNextDay } = parseInboundRangeForFilter(inboundTime);
      const arrivalClass = classifyReturnArrival(arrMinutes, arrivesNextDay);

      normalizedList.push({
        score: Math.max(0, Math.min(100, Math.round(Number(item.score) || 80))),
        airline,
        outboundTime,
        inboundTime,
        durationText,
        stopLabel,
        priceKrw: totalPrice > 0 ? totalPrice : null,
        totalPrice: totalPrice > 0 ? totalPrice : null,
        avgPerNightPrice: totalPrice > 0 ? Math.round(totalPrice / nightsCount) : null,
        perPersonPrice: perPersonPrice > 0 ? perPersonPrice : null,
        nightsCount,
        googleFlightsUrl,
        reason: String(item.reason || "").trim(),
        _arrivalClass: arrivalClass,
      });
    }

    let finalList = normalizedList;
    if (nextDayWorkday) {
      const nonOvernight = normalizedList.filter(
        (r) => r._arrivalClass !== "overnight_dawn" && r._arrivalClass !== "late_after_23"
      );
      if (nonOvernight.length > 0) {
        finalList = nonOvernight;
      }
    }

    const recommendations = finalList.slice(0, 5).map(({ _arrivalClass, ...rest }, idx) => ({
      rank: idx + 1,
      ...rest,
    }));

    if (recommendations.length === 0) {
      return res.status(404).json({
        ok: false,
        error: "스크린샷에서 항공편 정보를 찾지 못했습니다. 항공편 시간과 가격이 잘 보이는 화면을 캡처해 다시 올려 주세요.",
      });
    }

    let summaryText = String(parsed.summary || "").trim();
    if (nextDayWorkday && !summaryText.includes("심야") && !summaryText.includes("출근")) {
      summaryText = `다음 날 출근 일정을 고려해 심야·새벽 도착 편을 제외했습니다. ${summaryText}`.trim();
    }

    return res.json({
      ok: true,
      source: "screenshots",
      adults,
      nextDayWorkday,
      modelUsed,
      thinkingLevel,
      usedModel,
      totalFound: Math.max(Number(parsed.totalExtractedCount) || 0, recommendations.length),
      summary: summaryText,
      recommendations,
    });
  } catch (err) {
    console.error("[/api/analyze-flight-screenshots] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "스크린샷 항공권 분석 중 오류가 발생했습니다.",
    });
  }
});

function extractJsonFromText(rawText, logTag = "AI") {
  const raw = String(rawText || "");
  const trimmed = raw.trim();
  const candidates = [];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fenceMatch;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    if (fenceMatch[1] && fenceMatch[1].trim()) {
      candidates.push(fenceMatch[1].trim());
    }
  }

  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (withoutFence) candidates.push(withoutFence);

  const scanBalancedJson = (src, openChar, closeChar) => {
    const startIdx = src.indexOf(openChar);
    if (startIdx < 0) return null;
    for (let start = startIdx; start < src.length; start++) {
      if (src[start] !== openChar) continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < src.length; i++) {
        const ch = src[i];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === "\\") {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }
        if (ch === '"') {
          inString = true;
        } else if (ch === openChar) {
          depth += 1;
        } else if (ch === closeChar) {
          depth -= 1;
          if (depth === 0) {
            const slice = src.slice(start, i + 1);
            try {
              return JSON.parse(slice);
            } catch {
              break;
            }
          }
        }
      }
    }
    return null;
  };

  for (const cand of candidates) {
    try {
      return JSON.parse(cand);
    } catch {
      const objParsed = scanBalancedJson(cand, "{", "}");
      if (objParsed) return objParsed;
      const arrParsed = scanBalancedJson(cand, "[", "]");
      if (arrParsed) return arrParsed;
    }
  }

  console.warn(`[${logTag}] JSON 파싱 실패 원문(앞 600자):`, trimmed.slice(0, 600));
  throw new Error("AI 응답에서 유효한 JSON을 추출하지 못했습니다.");
}

function normalizeVisitStatus(raw) {
  const s = String(raw || "").trim();
  if (s.includes("예약")) return "사전 예약 필요";
  if (s.includes("확인")) return "방문 전 확인 필요";
  return "방문 가능";
}

function classifyHotelParking(amenities) {
  const list = Array.isArray(amenities) ? amenities.map((a) => String(a || "").toLowerCase()) : [];
  const joined = list.join(" | ");
  if (/무료\s*주차|free\s*parking|complimentary\s*parking/i.test(joined)) {
    return "무료 주차";
  }
  if (/주차|parking|valet/i.test(joined)) {
    return "주차 가능";
  }
  return "주차 확인 필요";
}

async function fetchSerpApiHotels(params) {
  const url = new URL("https://serpapi.com/search.json");
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  console.log("[SerpApi Hotels] 요청 파라미터:", JSON.stringify({
    engine: params.engine,
    q: params.q,
    check_in_date: params.check_in_date,
    check_out_date: params.check_out_date,
    adults: params.adults,
    currency: params.currency,
    hl: params.hl,
    gl: params.gl,
  }));

  const res = await fetch(url.toString());
  const data = await res.json();

  if (data && data.error && isNoResultsError(data.error)) {
    console.warn("[SerpApi Hotels] 조회 결과 없음:", data.error);
    return { properties: [] };
  }

  if (!res.ok || data.error) {
    throw new Error(data.error || `SerpApi 숙소 조회 실패 (HTTP ${res.status})`);
  }
  return data;
}

app.post("/api/generate-itinerary", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const {
      travelMode = "overseas",
      destination = "",
      startDate = "",
      endDate = "",
      dayScheduleInfo = [],
      adults: rawAdults = 1,
      outboundTime = "",
      inboundTime = "",
      styles = [],
      companionType = "",
      transport = "대중교통·도보",
      lodgingMoveStyle = "auto",
      confirmedHotels = [],
      nightLocations = [],
      hasConfirmedRental = false,
      extraRequest = "",
      reverifyConfirmedLodging = false,
      existingDays = [],
    } = req.body || {};

    const isDomestic = travelMode === "domestic";

    const dest = String(destination).trim();
    if (!dest) {
      return res.status(400).json({
        ok: false,
        error: "여행지 도시명을 입력해 주세요.",
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return res.status(400).json({
        ok: false,
        error: "먼저 상단에서 출발일과 도착일을 선택해 주세요.",
      });
    }

    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));
    const daysMeta = Array.isArray(dayScheduleInfo) ? dayScheduleInfo : [];
    const totalDays = Math.max(1, daysMeta.length || 1);
    const totalNights = Math.max(0, totalDays - 1);
    const stylesText = Array.isArray(styles) && styles.length > 0 ? styles.join(", ") : "균형 잡힌 핵심 관광과 맛집";

    const lodgingStyleMap = {
      auto: "AI 최적 판단 (권역 이동 포함: 거리가 먼 근교·온천지·공항 이동 동선을 따져 당일 왕복이 비효율적이면 숙소 이동 적극 추천)",
      single_base: "한 숙소 연박 위주 (짐 이동을 최소화하기 위해 중심 거점 한 곳에서 연박하는 동선 최우선)",
      move_by_zone: "권역별 숙소 이동 선호 (날짜별 주요 관광 권역에 맞춰 숙소를 옮겨 다니며 깊이 즐기는 동선 우선)",
    };
    const lodgingStyleText = lodgingStyleMap[lodgingMoveStyle] || lodgingStyleMap.auto;

    const confirmedHotelList = Array.isArray(confirmedHotels) ? confirmedHotels : [];
    const confirmedNightSet = new Set();
    if (confirmedHotelList.some((h) => h.night === "all" && String(h.name || "").trim())) {
      for (let n = 1; n <= totalNights; n += 1) confirmedNightSet.add(n);
    } else {
      confirmedHotelList.forEach((h) => {
        const n = Number(h.night);
        if (Number.isInteger(n) && n >= 1 && n <= totalNights && String(h.name || "").trim()) {
          confirmedNightSet.add(n);
        }
      });
    }
    const unconfirmedNightList = [];
    for (let n = 1; n <= totalNights; n += 1) {
      if (!confirmedNightSet.has(n)) unconfirmedNightList.push(n);
    }
    const unconfirmedNightsLabel = unconfirmedNightList.map((n) => `${n}박 차`).join(", ");

    const confirmedHotelLines = confirmedHotelList.length > 0
      ? confirmedHotelList
          .map((h) => `- ${h.night === "all" ? "전체 박" : `${h.night}박 차`}: [확정 숙소] "${h.name}"${h.area ? ` (사용자 참고 지역: ${h.area})` : ""}`)
          .join("\n")
      : "- 확정된 숙소 없음 (모든 박의 최적 숙박 지역을 AI가 동선에 맞춰 배정)";

    // 연속 숙박(연박) 구간 자동 감지
    const consecutiveStayNotes = [];
    if (confirmedHotelList.some((h) => h.night === "all") && totalNights >= 2) {
      consecutiveStayNotes.push(`전체 ${totalNights}박 동일 숙소 연박 (Day 2~Day ${totalDays - 1} 중간 날짜에 체크아웃·재체크인 절대 생성 금지)`);
    } else if (confirmedHotelList.length >= 2) {
      const sortedNights = [...confirmedHotelList]
        .filter((h) => Number.isInteger(Number(h.night)) && h.name)
        .sort((a, b) => Number(a.night) - Number(b.night));
      for (let i = 0; i < sortedNights.length - 1; i += 1) {
        const cur = sortedNights[i];
        const nxt = sortedNights[i + 1];
        if (Number(nxt.night) === Number(cur.night) + 1 && String(cur.name).trim() === String(nxt.name).trim()) {
          consecutiveStayNotes.push(`${cur.night}박~${nxt.night}박(${cur.name}) 연속 숙박 → Day ${nxt.night}에 체크아웃·짐 적재·재체크인 절대 금지`);
        }
      }
    }
    const consecutiveStayNoteText = consecutiveStayNotes.length > 0
      ? `\n- [연박 확정 규칙 — 엄수]: ${consecutiveStayNotes.join(" / ")}`
      : "";

    const nightLocationLines = Array.isArray(nightLocations) && nightLocations.length > 0
      ? nightLocations
          .map((n) => `- ${n.night}박 차 희망 지역: ${n.area || "미지정"}`)
          .join("\n")
      : "- 별도 지정 없음";

    const dayLines = daysMeta.length > 0
      ? daysMeta.map((d) => `- Day ${d.day}: ${d.date} (${d.weekday}요일)`).join("\n")
      : `- ${startDate} ~ ${endDate} (총 ${totalDays}일)`;

    const isCarTransport = /자차|렌터카/.test(String(transport || "")) || Boolean(hasConfirmedRental);
    const startMonth = Number(String(startDate || "").slice(5, 7)) || 0;
    const isWinterSeason = [12, 1, 2, 3].includes(startMonth);
    const isSnowyRegion = /홋카이도|삿포로|오타루|비에이|후라노|아사히카와|하코다테|노보리베쓰|아오모리|아키타|니가타|나가노|다테야마|강원|강릉|속초|평창|대관령|태백|인제|홍천|설악|한라/i.test(dest);
    const winterDrivingRule = (isWinterSeason || isSnowyRegion) && isCarTransport
      ? `\n   - [겨울철·강설 지역 자차 운전 보정]: ${startMonth ? `${startMonth}월 ` : ""}겨울철/강설 지역이므로 자차·렌터카 이동 시간은 일반 계절 대비 **1.3~1.5배 여유** 있게 산정해 \`transitFromPrev\`와 \`time\` 간격에 반영하세요.`
      : "";

    const extractFirstHHMM = (raw) => {
      const m = String(raw || "").match(/(\d{1,2}:\d{2})/);
      if (!m) return "";
      const [h, min] = m[1].split(":").map(Number);
      return Number.isFinite(h) && Number.isFinite(min) ? `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` : "";
    };
    const formatMinutesHHMM = (mins) => {
      const clamped = Math.max(0, Math.min(23 * 60 + 59, mins));
      const h = Math.floor(clamped / 60);
      const m = clamped % 60;
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    };
    const inboundDepHHMM = extractFirstHHMM(inboundTime);
    let returnTimelineRule = "";
    if (inboundDepHHMM) {
      const [ih, im] = inboundDepHHMM.split(":").map(Number);
      const depTotalMins = ih * 60 + im;
      const airportLeadMins = isDomestic ? 90 : 150; // 국제선 최소 2시간 30분 전 공항 도착
      const rentalLeadMins = isCarTransport ? 40 : 0; // 렌터카 주유·반납·셔틀 40분 추가
      const airportDeadline = formatMinutesHHMM(depTotalMins - airportLeadMins);
      const rentalDeadline = formatMinutesHHMM(depTotalMins - airportLeadMins - rentalLeadMins);
      returnTimelineRule = isCarTransport
        ? `\n  * **[귀국일 역산 강제]**: 오는 편 출발(${inboundDepHHMM}) 기준 ${isDomestic ? "최소 1시간 30분 전" : "국제선 최소 2시간 30분 전"}(${airportDeadline})까지 공항 도착 필수이며, 렌터카 주유·반납·셔틀 시간(40분)을 더해 **늦어도 ${rentalDeadline}까지 렌터카 반납소 도착**으로 역산 배치하세요. 시간이 촉박하면 시내 브런치·카페 일정을 무리하게 넣지 말고 공항 내 식사나 간편식으로 대체하세요.`
        : `\n  * **[귀국일 역산 강제]**: 오는 편 출발(${inboundDepHHMM}) 기준 ${isDomestic ? "최소 1시간 30분 전" : "국제선 최소 2시간 30분 전"}(**늦어도 ${airportDeadline}까지 공항 도착**)으로 역산 배치하세요. 시간이 촉박하면 시내 브런치 일정을 무리하게 넣지 말고 공항 내 식사나 간편식으로 대체하세요.`;
    }

    const flightContext = outboundTime || inboundTime
      ? `- 확정 항공편: 가는 편(${outboundTime || "미입력"}), 오는 편(${inboundTime || "미입력"})${outboundTime ? "\n  * Day 1 첫 일정은 가는 편 도착 시간 약 2시간 뒤(입국·수하물·시내 이동 고려)부터 시작하세요." : ""}${returnTimelineRule}`
      : `- 확정 항공편: 미입력 (Day 1은 오전 10~11시경 시작, 마지막 날은 오후 4~5시경 마무리로 자연스럽게 구성하세요.)`;

    const verificationSourceRule = isDomestic
      ? `   - 대한민국 국내 여행지이므로 해외 지도 대신 **네이버 플레이스, 카카오맵, 공식 인스타그램 및 공식 안내 페이지** 검색 결과를 기준으로 정기휴무 요일, 브레이크타임, 라스트오더, 입장 마감 시간을 검증하세요.`
      : `   - 영구 폐업했거나 장기 휴관 중인 장소는 절대 포함하지 마세요.`;
    const domesticExtraRule = isDomestic
      ? `\n   - 국내 여행지(강릉·속초·양양, 경주, 부산, 여수, 전주, 제주, 태안·서산 등)의 실제 지리적 거리와 도로·대중교통 동선을 반영하고, 권역이 넓으면 박수별 숙박 지역 이동(recommendedLodgingByNight)도 적극 제안하세요.${isCarTransport ? "\n   - 이동수단이 자차/렌터카이므로 각 장소의 memo에 현실적인 주차 팁(전용 주차장·공영주차장·주차 난이도 등)을 꼭 포함하세요." : ""}`
      : "";

    const unconfirmedLodgingRule = unconfirmedNightList.length > 0
      ? `\n   - **[미확정 박 숙소 임의 작명 금지 — 필수 엄수]**: 아직 숙소가 확정되지 않은 박(${unconfirmedNightsLabel})에 대해서는 본문 Day 일정의 체크인·숙소 복귀·다음 날 아침 체크아웃 \`place\`에 실제 호텔 브랜드명이나 가상의 숙소명을 절대 지어내지 마세요! 대신 반드시 **\`[추천 거점] {recommendedLodgingByNight에 배정한 해당 박의 area} 인근 숙소\`** 형식(예: \`[추천 거점] 삿포로역·스스키노 인근 숙소\`, \`[추천 거점] 조잔케이 온천 인근 숙소\`)으로만 표기하고, \`memo\`에 "추천 거점 인근 숙소 선택·확정 예정"을 적으며, 해당 거점 중심부 실제 좌표(\`lat\`, \`lng\`) 기준으로 주변 관광지·식당과의 이동 시간(\`transitFromPrev\`)을 계산하세요.`
      : "";

    const compactExistingDays = Boolean(reverifyConfirmedLodging) && Array.isArray(existingDays) && existingDays.length > 0
      ? existingDays.map((d) => ({
          day: d.day,
          items: (Array.isArray(d.items) ? d.items : []).map((it) => ({
            time: it.time || "",
            place: it.place || "",
            memo: it.memo || "",
          })),
        }))
      : null;

    const reverifyInstruction = compactExistingDays
      ? `\n[확정 숙소 기준 동선·이동시간 재검증 모드 — 최우선]\n- 사용자가 확정 숙소를 등록해 동선 재검증을 요청했습니다. 아래 기존 일정의 핵심 관광지·식당 구성을 최대한 유지하되:\n  1) 각 N박 차 확정 숙소는 **반드시 Day N의 체크인·숙소 복귀와 Day N+1의 오전 체크아웃에만** 정확히 매핑해 배치하세요(다른 박 차 숙소와 교차 배치 절대 금지).\n  2) Google 검색으로 확정 호텔의 실제 주소·위치를 확인해, 앞뒤 일정의 이동 수단·소요 시간(\`transitFromPrev\`), 방문 시각(\`time\`), \`lat\`/\`lng\`를 확정 숙소 실제 위치 기준으로 현실적으로 재계산하세요.\n  3) **도보 거리 엄수**: 실제 거리가 **1.2km(도보 15분) 초과**인 구간(예: 1.5km 이상 떨어진 스스키노 ↔ 삿포로역 JR타워·카니혼케 본점 등)을 \`도보 약 5분\`으로 축소하지 말고, 실제 걸릴 도보 시간(\`🚶 도보 약 20~30분\`)을 정직하게 적거나 \`🚇 지하철/전철\`, \`🚌 버스\`, \`🚕 택시\`, \`🚗 자차\` 이동 시간으로 안내하세요.\n  4) 연박 확정 구간은 중간 날짜 체크아웃·재체크인이 없도록 정리하세요.\n- 기존 일정 참고:\n${JSON.stringify(compactExistingDays)}\n`
      : "";

    const prompt = `당신은 실시간 영업 정보와 광역 동선·숙박 위치 최적화에 능숙한 전문 한국어 여행 플래너입니다.
Google 검색(꼭 필요한 핵심 명소·식당 휴무일·숙소 위치·입장료 확인 위주로 3~5회 이내 묶음 검색 권장)을 활용해 실제 영업 여부, 정기휴무일, 영업시간, 계절별 개방 여부, 그리고 **숙소와 관광지 간 실제 이동 거리/소요 시간**을 검증한 뒤 아래 여행 조건에 맞는 일차별 여행 일정과 박수별 최적 숙박 지역을 간결한 JSON으로 작성해 주세요.

[여행 기본 조건]
- 여행 유형: ${isDomestic ? "대한민국 국내여행" : "해외여행"}
- 여행지: ${dest}
- 여행 기간: ${startDate} ~ ${endDate} (총 ${totalNights}박 ${totalDays}일)
- 일차별 날짜와 요일:
${dayLines}
- 여행 인원: 성인 ${adults}명 (${companionType || (adults === 1 ? "혼자 여행" : "동행 여행")})
- 이동수단: ${transport}${hasConfirmedRental ? " (렌터카 확정됨)" : ""}
- 선호 여행 스타일: ${stylesText}
- 숙소 이동 방식: ${lodgingStyleText}
- 확정된 숙소 현황 (확정된 박은 해당 호텔의 실제 위치를 고정 거점으로 삼아 동선을 짜세요):
${confirmedHotelLines}${consecutiveStayNoteText}
- 현재 박수별 희망 지역 참고:
${nightLocationLines}
${flightContext}
- 추가 요청사항: ${String(extraRequest || "").trim() || "없음"}
${reverifyInstruction}
[필수 검증 및 작성 규칙]
1. [폐업·휴무·시간대 검증 및 웨이팅 반영]:
${verificationSourceRule}
   - 영구 폐업했거나 장기 휴관 중인 장소는 절대 포함하지 마세요.
   - 각 날짜의 '요일'을 대조해 해당 요일이 정기휴무인 식당·박물관·관광지는 그날 일정에서 제외하세요.
   - 방문 예정 시간(HH:MM)이 실제 영업시간(브레이크 타임·라스트오더·입장 마감 포함) 안에 들어오도록 배치하고, 계절상 출입이 통제되는 장소(겨울철 폐쇄 등)도 제외하세요.
   - 피크타임 대기가 긴 유명 맛집(회전초밥, 징기스칸, 인기 라멘·스프카레 등)을 배치할 때는 식사 시간 외에 **실제 예상 대기 시간(40~90분)**을 뒤 일정의 시작 시각(\`time\`) 간격에 반드시 반영해 일정이 밀리지 않게 하세요.${winterDrivingRule}
2. [확정 숙소 실제 위치 준수 및 광역 권역 설계]:
   - 사용자가 확정한 숙소명 뒤에 AI가 임의로 \`(삿포로역)\`, \`(스스키노)\` 같은 가짜 지역 괄호 설명을 덧붙이지 말고, Google 검색으로 해당 호텔의 실제 행정구역과 위치를 조회해 실제 도보/차량 이동 수단과 소요 시간을 계산하세요.
   - **[도보 이동 가능 거리 현실화 — 1.2km / 도보 15분 초과 축소 금지]**: 실제 거리가 **1.2km(도보 15분) 이하**일 때만 \`🚶 도보 약 N분\`을 사용하세요. 실제 거리가 1.5km 이상 떨어진 구간(예: 스스키노 호텔 ↔ 삿포로역 JR타워·카니혼케 본점 등)을 \`도보 약 5~10분\`으로 축소 표기하지 말고, 도보 15분 초과 시에는 실제 도보 소요 시간(\`🚶 도보 약 20~30분\`)을 그대로 적거나 현실적인 교통수단(\`🚇 지하철 약 10분\`, \`🚌 버스 약 12분\`, \`🚗 자차 약 8분\`)으로 안내하세요.
   - 여행지(${dest})의 실제 지리적 거리와 이동 시간을 계산해, 당일 왕복이 비효율적인 권역은 숙소 이동 방식(${lodgingMoveStyle})과 이동수단(${transport})을 고려해 숙소 이동 동선을 적극적으로 설계하세요.${domesticExtraRule}
   - 이미 확정된 숙소가 있는 박은 해당 숙소 위치를 절대 변경하지 말고 고정 거점으로 삼아 앞뒤 동선을 맞추세요.
3. [일정표 내 체크인·복귀·연박·미확정 거점 처리]:
   - **각 N박 차 확정 숙소는 반드시 해당 박 차에 대응하는 Day N(체크인·숙소 복귀)과 Day N+1(오전 체크아웃) 항목에만 정확히 배치**하세요. 1박 차 확정 숙소와 4박 차 확정 숙소를 Day 1·Day 4에 교차 혼동해 적지 마세요.
   - **동일한 숙소에서 연속으로 숙박하는 연박 일정(1박 차·2박 차 동일 숙소 등)의 중간 날짜에는 '체크아웃 및 짐 적재'와 '재체크인' 일정을 절대 생성하지 마세요.** 연박 중간 날은 오전 "[숙소명] 출발" 또는 바로 첫 일정으로 시작하고, 밤에 "[숙소명] 복귀 및 휴식"만 표기하세요.
   - 숙소가 실제로 다른 호텔/지역으로 바뀌는 날에만:
     * 오전: "[이전 숙소명] 체크아웃 및 짐 이동" (메모에 ${isCarTransport ? "차량 적재 및 이동·주차 팁" : "역 코인로커 또는 숙소 짐 보관 서비스 활용 팁"} 기재)
     * 오후(15:00~16:00 전후): "[새 숙소명] 체크인 및 휴식"
     * 밤(20:30~22:00 전후): "[새 숙소명] 복귀 및 휴식"
   - 마지막 귀국 날(Day ${totalDays})은 전날 밤(${totalNights}박 차) 묵은 숙소에서 출발해 위 [귀국일 역산 강제] 마감 시각을 지키는 현실적인 공항 이동 일정으로 마무리하세요.${unconfirmedLodgingRule}
4. [실존 단일 상호명 강제 & 점심·저녁 식당 1~3순위 추천 (필수)]:
   - 모든 \`place\`와 \`restaurantOptions[].name\`에는 **실제 영업 중인 단일 상호명만** 출력하세요. \`/ 1순위 식당\`, \`등 소바 전문\`, \`(호텔 내 또는 근교 브런치)\`, \`A 또는 B\` 같은 설명 문구나 불확실한 조합 상호명은 절대 넣지 마세요.
   - 모든 일정 항목(items)과 식당 추천 항목(restaurantOptions)에 대해 **도시 중심 좌표를 복붙하지 말고, 각 건물·관광지·식당의 실제 지리적 위도(lat)와 경도(lng) 숫자**를 반드시 개별적으로 찾아 포함하세요. (서로 다른 장소가 동일한 좌표로 중복되지 않도록 주의하세요.)
   - 하루 일정 중 **점심(11:30~14:00)과 저녁(17:30~21:00) 식사 슬롯**에는 메인 식당(1순위) 외에 동선상 이동 가능한 대안 식당을 포함해 **총 3순위(rank: 1, 2, 3)**를 restaurantOptions 배열로 반드시 반환하세요. (식사가 아닌 관광·카페·숙소 항목 및 숙박 플랜 포함 식사는 restaurantOptions를 빈 배열 []로 두세요.)
   - [평점 표기 규칙]:
     * ${isDomestic ? "국내여행이므로 네이버/카카오 검색 결과의 평점(예: '네이버 평점 4.5', '카카오 평점 4.3')을 ratingLabel에 표기하고, 확인 불가 시 없는 숫자를 지어내지 말고 '현지 인기 맛집'으로 표기하세요." : "해외여행 중 일본 지역이라면 Google 검색으로 실제 타베로그(Tabelog) 검색 결과에 노출된 평점(예: '타베로그 3.58')을 최우선으로 ratingLabel에 표기하세요. 타베로그 평점을 확인할 수 없거나 비일본 지역이면 없는 숫자를 지어내지 말고 '구글 평점 4.3' 또는 '현지 인기 맛집'으로 표기하세요."}
   - [영업 유무 교차 검증 및 웨이팅 대안]:
     * 1·2·3순위 식당 모두 해당 날짜의 정확한 요일과 식사 예정 시간에 실제 영업 중인지(정기휴무일·브레이크타임·라스트오더)를 교차 검증해 verifiedHours에 명시하세요.
     * 각 식당의 예상 웨이팅·예약 팁을 waitingInfo(예: "웨이팅 약 40~60분 · 오픈 전 대기 권장", "웨이팅 짧음 · 회전율 빠름", "사전 예약 가능")에 기재하고, 1순위 웨이팅이 길 경우를 대비해 **2순위 또는 3순위 중 최소 1곳은 웨이팅이 적거나 예약이 수월한 대안 맛집**으로 구성하세요.
   - [예상 식비 추정 및 숙박 플랜 포함 이중 합산 방지 (필수)]:
     * **료칸 가이세키 석식·조식, 온천 호텔 조석식, 올인클루시브 숙소 등 숙박 플랜에 이미 포함된 식사의 경우**: 일정 \`memo\`에 반드시 \`(숙박 플랜 포함)\`을 표기하고, \`estimatedCostPerPersonKRW\`는 **\`0\`**으로 반환하며 \`restaurantOptions\`는 빈 배열 \`[]\`(또는 \`estimatedCostPerPersonKRW: 0\`, \`priceNote: "숙박 플랜 포함 (0원)"\`)로 처리해 숙박비와 식비가 이중 합산되지 않도록 하세요.
     * 일반 외식 점심·저녁의 1·2·3순위 각 restaurantOptions 객체마다 estimatedCostPerPersonKRW와 priceNote를 반드시 포함하세요.
     * estimatedCostPerPersonKRW: 해당 식당에서 일반 식사 1끼(대표 메뉴 1개 + 음료/사이드 등 일반적 주문 기준)를 할 때의 **성인 1인당 예상 비용(원화 환산 정수, 천 원 단위 반올림)** (예: 일본 라멘집 15000, 징기스칸/야키니쿠 45000, 국내 순두부집 13000).
     * priceNote: 1인당 예상 가격과 기준 메뉴를 요약한 짧은 한글 문구 (예: "1인 약 18,000원 (런치 정식 기준)", "1인 약 45,000원 (대표 메뉴·주류 포함)").
   - [결제 수단(Cash Only) 및 구간 이동시간 (필수)]:
     * 모든 일정 항목(items)과 점심·저녁 1~3순위 식당(restaurantOptions)마다 paymentType과 estimatedCashPerPersonKRW를 반드시 포함하세요.
     * paymentType: Google 검색으로 실제 결제 수단을 검증해 "cash_only"(현금만 가능), "cash_preferred"(현금 권장 / 일부 현금 필수), "card_ok"(카드·간편결제 가능) 중 하나를 반환하세요.
     * estimatedCashPerPersonKRW: 현금 결제가 필요하거나 권장되는 성인 1인당 예상 현금 비용(원화 환산 정수). card_ok이면 0, cash_only 또는 cash_preferred이면 예상 식비·입장료·교통비(원)를 입력하세요.
     * transitFromPrev: 각 일차의 첫 번째 항목은 "" 빈 문자열로 두고, 두 번째 항목부터는 직전 장소로부터의 실제 거리·소요 시간을 반영한 이동 수단과 소요 시간(예: 1.2km 이내는 "🚶 도보 약 10분", 1.2km 초과는 실제 "🚶 도보 약 25분" 또는 "🚇 지하철 약 12분" / "🚗 자차 약 15분")을 반드시 작성하세요.
     * areaCity: 해당 장소 또는 식당이 **실제로 위치한 시·군·인근 도시명**을 정확히 적으세요 (예: 삿포로 시내면 "삿포로", 오타루의 타키나미 식당·르타오 파토스·운하면 "오타루", 조잔케이면 "조잔케이", 신치토세/치토세면 "치토세"). 외곽·인근 도시에 있는 장소에 여행 대표 도시명을 잘못 적지 마세요.
   - [방문지 예상 입장료·유료 시설명 정확히 표기 (필수)]:
     * 식사·단순 이동이 아닌 모든 관광지·박물관·전망대·사찰·신사·체험·테마파크 방문 항목마다 Google 검색으로 실제 성인 입장료를 확인해 estimatedAdmissionPerPersonKRW, admissionNote, admissionFacilityName을 반드시 포함하세요.
     * estimatedAdmissionPerPersonKRW: 성인 1인 기준 예상 입장료(원화 환산 정수, 천 원 단위 반올림). 무료 입장이거나 식사·숙소 체크인/복귀·단순 이동 일정이면 반드시 0을 반환하세요.
     * admissionFacilityName: 무료 공원·광장과 유료 전망대·시설이 함께 포함된 경우(예: 오도리 공원 산책 + 삿포로 TV 타워 전망대) 경비 항목명이 헷갈리지 않도록 **실제 유료 시설명만** 정확히 적으세요(예: "삿포로 TV 타워 전망대"). 무료 장소거나 단독 유료 명소와 place 이름이 같다면 place명 또는 ""을 반환하세요.
     * admissionNote: 입장료 안내 짧은 한글 문구 (예: "1인 약 15,000원 (1,600엔)", "1인 8,000원 · 온라인 사전예매 권장", "무료 입장"). 식사·단순 이동·숙박 항목은 빈 문자열 ""을 반환하세요.
     * 입장료가 있는 장소의 paymentType이 cash_only 또는 cash_preferred라면(예: 일본 사찰·신사·전통 정원 등), estimatedCashPerPersonKRW에 estimatedAdmissionPerPersonKRW 금액이 빠짐없이 반영되도록 하세요.
   - 1순위 식당의 이름·대표 메뉴·영업시간·결제수단·좌표는 해당 식사 일정의 메인 place·memo·hoursInfo·paymentType·estimatedCashPerPersonKRW·lat·lng와 일치시키세요.
5. [응답 형식]:
   - 마크다운 설명 없이 아래 JSON 형식만 정확히 반환하고, 각 텍스트 필드(memo, reason, waitingInfo, verifiedHours, priceNote, admissionNote)는 핵심만 담아 25자 안팎의 짧은 1줄로 작성해 응답 속도를 높이세요.
   - visitStatus는 반드시 "방문 가능", "사전 예약 필요", "방문 전 확인 필요" 중 하나만 사용하세요.
   - hoursInfo는 "11:00~21:00 · 수요일 휴무"처럼 간결하게 작성하세요 (숙소 체크인/체크아웃/복귀 항목은 "체크인 15:00 / 체크아웃 11:00" 등).
   - recommendedLodgingByNight에는 1박 차부터 ${totalNights}박 차까지 모든 박의 추천 숙박 지역(area: 숙소 검색에 바로 쓰기 좋은 구체적 지역명, 예 ${isDomestic ? '"강릉 경포·안목", "속초 중앙시장·영랑호"' : '"삿포로역·스스키노", "조잔케이 온천"'})과 1줄 이유(reason)를 반드시 빠짐없이 포함하세요.
   - packingList는 ${dest}의 계절(${startDate.slice(5, 7)}월)·이동수단·여행 스타일에 맞는 준비물 5~8개를 한국어로 작성하세요.`;

    const promptJsonExample = `

{
  "recommendedTitle": "${isDomestic ? "예: 강릉·속초 동해안 미식 힐링 2박 3일" : "예: 삿포로·조잔케이 겨울 미식 온천 4박 5일"}",
  "recommendedLodgingByNight": [
    { "night": 1, "area": "${isDomestic ? "강릉 경포·안목" : "삿포로역·스스키노"}", "reason": "첫날 핵심 명소 및 저녁 식사 접근성 최적" }
  ],
  "days": [
    {
      "day": 1,
      "items": [
        {
          "time": "12:00",
          "place": "단일 실제 상호명",
          "areaCity": "${isDomestic ? "강릉" : "삿포로"}",
          "memo": "대표 메뉴 및 핵심 팁 1줄",
          "hoursInfo": "11:00~21:00 · 수요일 휴무",
          "visitStatus": "방문 가능",
          "paymentType": "cash_only",
          "estimatedCashPerPersonKRW": 18000,
          "estimatedAdmissionPerPersonKRW": 0,
          "admissionFacilityName": "",
          "admissionNote": "",
          "transitFromPrev": "🚇 지하철 약 15분",
          "lat": 43.0686,
          "lng": 141.3508,
          "restaurantOptions": [
            {
              "rank": 1,
              "name": "단일 실제 상호명",
              "ratingLabel": "${isDomestic ? "네이버 평점 4.5" : "타베로그 3.58"}",
              "signatureMenu": "대표 메뉴 1줄 설명",
              "verifiedHours": "11:00~21:00 (L.O 20:30) · 수요일 휴무",
              "waitingInfo": "웨이팅 약 40분 · 오픈 전 대기 권장",
              "estimatedCostPerPersonKRW": 18000,
              "priceNote": "1인 약 18,000원 (런치 정식 기준)",
              "paymentType": "cash_only",
              "estimatedCashPerPersonKRW": 18000,
              "lat": 43.0686,
              "lng": 141.3508
            }
          ]
        }
      ]
    }
  ],
  "packingList": ["보조배터리", "편한 운동화"]
}`;
    const fullPrompt = `${prompt}${promptJsonExample}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        recommendedTitle: { type: Type.STRING },
        recommendedLodgingByNight: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              night: { type: Type.INTEGER },
              area: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["night", "area", "reason"],
          },
        },
        days: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              day: { type: Type.INTEGER },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    time: { type: Type.STRING },
                    place: { type: Type.STRING },
                    areaCity: { type: Type.STRING },
                    memo: { type: Type.STRING },
                    hoursInfo: { type: Type.STRING },
                    visitStatus: { type: Type.STRING },
                    paymentType: { type: Type.STRING },
                    estimatedCashPerPersonKRW: { type: Type.INTEGER },
                    estimatedAdmissionPerPersonKRW: { type: Type.INTEGER },
                    admissionFacilityName: { type: Type.STRING },
                    admissionNote: { type: Type.STRING },
                    transitFromPrev: { type: Type.STRING },
                    lat: { type: Type.NUMBER },
                    lng: { type: Type.NUMBER },
                    restaurantOptions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          rank: { type: Type.INTEGER },
                          name: { type: Type.STRING },
                          ratingLabel: { type: Type.STRING },
                          signatureMenu: { type: Type.STRING },
                          verifiedHours: { type: Type.STRING },
                          waitingInfo: { type: Type.STRING },
                          estimatedCostPerPersonKRW: { type: Type.INTEGER },
                          priceNote: { type: Type.STRING },
                          paymentType: { type: Type.STRING },
                          estimatedCashPerPersonKRW: { type: Type.INTEGER },
                          lat: { type: Type.NUMBER },
                          lng: { type: Type.NUMBER },
                        },
                        required: [
                          "rank",
                          "name",
                          "ratingLabel",
                          "signatureMenu",
                          "verifiedHours",
                          "waitingInfo",
                          "estimatedCostPerPersonKRW",
                          "priceNote",
                          "paymentType",
                          "estimatedCashPerPersonKRW",
                        ],
                      },
                    },
                  },
                  required: [
                    "time",
                    "place",
                    "memo",
                    "hoursInfo",
                    "visitStatus",
                    "paymentType",
                    "estimatedCashPerPersonKRW",
                    "estimatedAdmissionPerPersonKRW",
                    "admissionNote",
                    "transitFromPrev",
                    "lat",
                    "lng",
                  ],
                },
              },
            },
            required: ["day", "items"],
          },
        },
        packingList: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ["recommendedTitle", "recommendedLodgingByNight", "days", "packingList"],
    };

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed, modelUsed, thinkingLevel, usedModel, groundedUsed } = await generateJsonWithGeminiModels(ai, {
      models: ITINERARY_MODELS,
      contents: fullPrompt,
      useSearchTool: true,
      responseSchema,
      temperature: 0.3,
      timeoutMs: 105000,
      logTag: "Itinerary AI",
      validate: (json) => Boolean(json && Array.isArray(json.days)),
    });

    const parseCoord = (val, limit) => {
      const n = Number(val);
      return Number.isFinite(n) && n !== 0 && Math.abs(n) <= limit ? Number(n.toFixed(6)) : null;
    };

    const normalizedDays = parsed.days
      .map((d) => {
        const dayNum = Number(d.day);
        if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > totalDays) return null;
        const items = Array.isArray(d.items)
          ? d.items
              .map((it, idx) => normalizeScheduleItem(it, idx, parseCoord))
              .filter(Boolean)
          : [];
        return { day: dayNum, items };
      })
      .filter(Boolean);

    const recommendedLodgingByNight = Array.isArray(parsed.recommendedLodgingByNight)
      ? parsed.recommendedLodgingByNight
          .map((item) => {
            const night = Number(item.night);
            const area = String(item.area || "").trim();
            if (!Number.isInteger(night) || night < 1 || night > totalNights || !area) return null;
            return {
              night,
              area,
              reason: String(item.reason || "").trim(),
            };
          })
          .filter(Boolean)
      : [];

    const packingList = Array.isArray(parsed.packingList)
      ? [...new Set(parsed.packingList.map((p) => String(p || "").trim()).filter(Boolean))].slice(0, 10)
      : [];

    return res.json({
      ok: true,
      modelUsed,
      thinkingLevel,
      usedModel,
      groundedUsed,
      recommendedTitle: String(parsed.recommendedTitle || "").trim(),
      recommendedLodgingByNight,
      days: normalizedDays,
      packingList,
    });
  } catch (err) {
    console.error("[/api/generate-itinerary] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "AI 맞춤 여행 일정 생성 중 오류가 발생했습니다.",
    });
  }
});

app.post("/api/recommend-hotels", async (req, res) => {
  try {
    const serpApiKey = process.env.SERPAPI_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    if (!serpApiKey || !geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 SERPAPI_KEY 또는 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const body = req.body || {};
    const city = body.city ?? body.area ?? "";
    const checkInDate = String(body.checkInDate ?? body.checkIn ?? "").trim();
    const checkOutDate = String(body.checkOutDate ?? body.checkOut ?? "").trim();
    const nightLabel = body.nightLabel ?? "";
    const isConsecutiveStay = Boolean(body.isConsecutiveStay);
    const rawAdults = body.adults ?? 1;
    const rawRooms = body.rooms ?? body.roomCount ?? 1;
    const rawNightsCount = body.nightsCount;
    const concept = body.concept ?? "";
    const parkingPref = String(body.parkingPref ?? body.parking ?? "any").trim() || "any"; // "any" | "required" | "free_first"
    const daySchedules = body.daySchedules ?? [];
    const nextDaySchedules = body.nextDaySchedules ?? [];

    const rawCity = String(city).trim();
    if (!rawCity) {
      return res.status(400).json({
        ok: false,
        error: "숙박 도시 또는 지역을 입력해 주세요.",
      });
    }
    const targetCity = rawCity.replace(/[·,/|()]+/g, " ").replace(/\s+/g, " ").trim() || rawCity;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkInDate) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOutDate)) {
      return res.status(400).json({
        ok: false,
        error: "체크인·체크아웃 날짜를 확인해 주세요.",
      });
    }

    const inDate = new Date(`${checkInDate}T00:00:00`);
    const outDate = new Date(`${checkOutDate}T00:00:00`);
    const computedNights = Math.max(1, Math.round((outDate.getTime() - inDate.getTime()) / 86400000));
    const nightsCount = Math.max(1, Number(rawNightsCount) || computedNights);
    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));
    const rooms = Math.max(1, Math.min(4, Math.round(Number(rawRooms) || 1)));
    const perRoomAdults = Math.max(1, Math.ceil(adults / rooms));
    const roomOccupancyDesc =
      rooms === 1
        ? `성인 ${adults}명, 1객실 (${adults}인 1실)`
        : adults % rooms === 0
          ? `성인 ${adults}명, ${rooms}객실 (${adults / rooms}인×${rooms}실)`
          : `성인 ${adults}명, ${rooms}객실 (1실당 약 ${(adults / rooms).toFixed(1)}명)`;
    const conceptStr = String(concept).trim();

    const queryParts = [targetCity];
    if (conceptStr) {
      queryParts.push(conceptStr);
    } else if (rooms === 1 && adults >= 3) {
      queryParts.push("패밀리룸 호텔");
    } else {
      queryParts.push("호텔");
    }
    if (parkingPref === "free_first") {
      queryParts.push("무료 주차");
    } else if (parkingPref === "required") {
      queryParts.push("주차 가능");
    }

    let hotelData = await fetchSerpApiHotels({
      engine: "google_hotels",
      q: queryParts.join(" "),
      check_in_date: checkInDate,
      check_out_date: checkOutDate,
      adults: perRoomAdults,
      currency: "KRW",
      hl: "ko",
      gl: "kr",
      api_key: serpApiKey,
    });

    let properties = Array.isArray(hotelData.properties) ? hotelData.properties : [];

    // 컨셉/주차 키워드가 너무 구체적이라 적으면 지역 기본 검색으로 재시도
    if (properties.length === 0 && (conceptStr || parkingPref !== "any" || (rooms === 1 && adults >= 3))) {
      console.log("[SerpApi Hotels] 상세 키워드 0건 → 지역 기본 검색으로 재시도합니다.");
      hotelData = await fetchSerpApiHotels({
        engine: "google_hotels",
        q: `${targetCity} 호텔`,
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        adults: perRoomAdults,
        currency: "KRW",
        hl: "ko",
        gl: "kr",
        api_key: serpApiKey,
      });
      properties = Array.isArray(hotelData.properties) ? hotelData.properties : [];
    }

    // 여전히 0건이면 hl=en, gl=us 폴백
    if (properties.length === 0) {
      console.log("[SerpApi Hotels] hl=ko, gl=kr 0건 → hl=en, gl=us로 재시도합니다.");
      hotelData = await fetchSerpApiHotels({
        engine: "google_hotels",
        q: `${targetCity} hotel`,
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        adults: perRoomAdults,
        currency: "KRW",
        hl: "en",
        gl: "us",
        api_key: serpApiKey,
      });
      properties = Array.isArray(hotelData.properties) ? hotelData.properties : [];
    }

    // 세부 거점명이 너무 좁아 후보가 부족(< 3건)할 때만 상위 토큰으로 후보를 보강하고, 1.5km~2.5km 범위 내 선별은 Gemini가 판단
    if (properties.length < 3) {
      const strippedCity = targetCity
        .split(" ")[0]
        .replace(/(?:역|온천|시내|중심|공항|해변|항구)$/, "")
        .trim();
      const parentToken = strippedCity || targetCity.split(" ")[0];
      if (parentToken && parentToken !== targetCity) {
        const extraData = await fetchSerpApiHotels({
          engine: "google_hotels",
          q: `${parentToken} 호텔`,
          check_in_date: checkInDate,
          check_out_date: checkOutDate,
          adults: perRoomAdults,
          currency: "KRW",
          hl: "ko",
          gl: "kr",
          api_key: serpApiKey,
        });
        const extraProps = Array.isArray(extraData.properties) ? extraData.properties : [];
        const seenNames = new Set(properties.map((p) => String(p.name || "").trim().toLowerCase()));
        for (const ep of extraProps) {
          const epName = String(ep.name || "").trim().toLowerCase();
          if (epName && !seenNames.has(epName)) {
            seenNames.add(epName);
            properties.push(ep);
          }
        }
      }
    }

    const candidates = properties
      .slice(0, 18)
      .map((prop, idx) => {
        const name = String(prop.name || "").trim();
        if (!name) return null;

        const totalExtracted =
          Number(prop.total_rate?.extracted_lowest) ||
          Number(prop.total_rate?.extracted_before_taxes_fees) ||
          0;
        const perNightExtracted =
          Number(prop.rate_per_night?.extracted_lowest) ||
          Number(prop.rate_per_night?.extracted_before_taxes_fees) ||
          0;

        let singleRoomPrice = totalExtracted > 0 ? Math.round(totalExtracted) : 0;
        if (singleRoomPrice === 0 && perNightExtracted > 0) {
          singleRoomPrice = Math.round(perNightExtracted * nightsCount);
        }
        if (singleRoomPrice === 0) return null;
        const totalPrice = singleRoomPrice * rooms;

        const amenities = Array.isArray(prop.amenities) ? prop.amenities.slice(0, 12) : [];
        const parkingLabel = classifyHotelParking(amenities);
        const nearby = Array.isArray(prop.nearby_places)
          ? prop.nearby_places.slice(0, 2).map((p) => p.name).filter(Boolean).join(", ")
          : "";
        const gpsLat = Number(prop.gps_coordinates?.latitude);
        const gpsLng = Number(prop.gps_coordinates?.longitude);
        const gpsCoordinates =
          Number.isFinite(gpsLat) && Number.isFinite(gpsLng) && gpsLat !== 0 && gpsLng !== 0
            ? { lat: Number(gpsLat.toFixed(5)), lng: Number(gpsLng.toFixed(5)) }
            : null;

        return {
          id: idx + 1,
          name,
          singleRoomPrice,
          totalPrice,
          avgPerNightPrice: Math.round(totalPrice / nightsCount),
          perPersonPrice: Math.round(totalPrice / adults),
          rating: typeof prop.overall_rating === "number" ? Number(prop.overall_rating.toFixed(1)) : null,
          reviews: Number(prop.reviews) || 0,
          hotelClass: prop.hotel_class || (prop.extracted_hotel_class ? `${prop.extracted_hotel_class}성급` : ""),
          parkingLabel,
          amenities: amenities.join(", "),
          locationHint: nearby || prop.type || rawCity,
          gpsCoordinates,
          link:
            prop.link ||
            `https://www.google.com/travel/hotels/${encodeURIComponent(targetCity)}?q=${encodeURIComponent(name)}`,
        };
      })
      .filter(Boolean);

    if (candidates.length === 0) {
      return res.status(404).json({
        ok: false,
        error: "해당 조건의 구글 호텔 검색 결과가 없습니다. 컨셉을 단순화하거나 위의 구글 호텔·아고다·부킹닷컴 버튼을 이용해 보세요.",
      });
    }

    const parkingPrefText =
      parkingPref === "free_first"
        ? "무료 주차 우선 (렌터카 여행)"
        : parkingPref === "required"
          ? "주차 가능 필수 (유료 포함)"
          : "주차 상관없음";

    const dayScheduleText = Array.isArray(daySchedules) && daySchedules.length > 0
      ? daySchedules.map((s) => `${s.time || "시간미정"} ${s.place}`).join(" → ")
      : "등록된 일정 없음";
    const nextDayScheduleText = Array.isArray(nextDaySchedules) && nextDaySchedules.length > 0
      ? nextDaySchedules.map((s) => `${s.time || "시간미정"} ${s.place}`).join(" → ")
      : "등록된 일정 없음";

    const candidatesForPrompt = candidates.map(({ link, ...rest }) => rest);

    const prompt = `당신은 숙소 위치 반경 검증과 컨셉·체급별 가성비를 정확히 평가하는 한국인 여행자용 숙소 추천 전문가입니다.
Google 검색과 아래 후보의 실제 위치(gpsCoordinates·locationHint)를 대조해 지정된 추천 거점("${rawCity}") 중심 반경 1.5km 이내 숙소를 최우선으로 고르되, 조건에 맞는 숙소가 5개 미만이면 반경 2.5km 이내 또는 제휴 유료 주차 호텔까지 유연하게 확장하여 **최소 3~5개(후보가 3개 미만이면 전수) 추천 리스트**를 반드시 선정해 주세요.

[사용자 숙소 조건]
- 숙박 형태 및 일정: ${nightsCount >= 2 || isConsecutiveStay ? `연속 ${nightsCount}연박 (${nightLabel || `${nightsCount}연박`}, ${checkInDate} ~ ${checkOutDate})` : `${nightLabel || "1박"} (${checkInDate} ~ ${checkOutDate}, 1박)`}
- 지정 추천 거점(도시/지역): ${rawCity}
- 투숙 인원 및 객실 구성: ${roomOccupancyDesc} (주의: 후보 목록의 singleRoomPrice는 1객실·${nightsCount}박 기준 요금이고, totalPrice는 이미 **${nightsCount}박 전체 · ${rooms}객실 합계 총액**, avgPerNightPrice는 **1박 평균가(${rooms}객실 기준)**입니다.)
- 원하는 숙소 컨셉: ${conceptStr || "위치 좋고 깔끔한 가성비 숙소"}
- 주차 조건: ${parkingPrefText}
- 해당 날짜(Day N) 일정: ${dayScheduleText}
- 체크아웃/다음 일정: ${nextDayScheduleText}

[위치 반경, 유연한 확장, 연박·객실 수용 조건 및 평가 기준]
1. **위치 반경 우선 & 3~5개 보장 확장 규칙**:
   - 1순위: 지정된 거점("${rawCity}") 중심지(핵심 역·온천가·번화가) 기준 **반경 1.5km(도보 15분) 이내**에 위치한 숙소를 가장 높은 순위로 선정하세요.
   - 2순위(자동 확장): 1.5km 이내에서 컨셉·주차·인원 조건을 모두 만족하는 숙소가 5개 미만일 경우 **절대 0건을 반환하지 말고**, 반경 **2.5km 이내** 또는 차량/택시 10분 이내 인접 권역 후보까지 순차적으로 확장해 **최소 3~5개의 추천 목록을 채워 주세요.** (거리 정보는 \`distanceFromBase\`에 솔직히 명시)
2. **객실 구성('몇 인 몇 실') 및 ${nightsCount >= 2 ? "연속 연박" : "숙박"} 적합성 평가 (${roomOccupancyDesc})**:
   - ${rooms === 1 && adults >= 3 ? `현재 1객실에 성인 ${adults}명이 함께 투숙해야 합니다. 화실(다다미방), 패밀리룸, 트리플/쿼드룸, 커넥팅룸 등 성인 ${adults}명 투숙이 가능한 숙소를 우선 선정하되, 후보가 부족하면 2인실 추가 또는 패밀리 스위트 가능 후보를 포함해 최소 3~5개를 구성하세요.` : `현재 ${rooms}객실 구성(${roomOccupancyDesc})에 맞춰 트윈/더블 등 ${rooms}객실 투숙이 적합한 숙소를 선정하고, ${nightsCount >= 2 ? `${nightsCount}연박 전체 · ` : ""}${rooms}객실 합계 기준으로 가성비를 평가하세요.`}${nightsCount >= 2 ? `\n   - ${checkInDate}~${checkOutDate} 연속 ${nightsCount}연박 투숙 기준으로 중간 객실 이동 없이 머물기 편한 숙소를 우선 선정하세요.` : ""}
3. **주차 조건 유연 적용 (${parkingPref === "free_first" ? "무료 주차 우선 예외 규칙 적용" : "일반 규칙"})**:
   - 무료 주차 호텔을 우선 추천하되, 반경 내 무료 주차 호텔이 5개 미만이면 **부설·제휴 유료 주차장 보유 호텔**을 적극 포함하여 최소 3~5개를 맞추고 예상 주차 요금을 \`parkingNote\`에 명시하세요.
4. **컨셉 적합도 & 체급 내 가성비 & 동선**:
   - 요청 컨셉(${conceptStr || "일반 호텔"})의 동급 시세 대비 온천·식사·시설·평점·리뷰 퀄리티와 일정 이동 편의성을 종합 평가하세요.

[조회된 숙소 후보 목록]
${JSON.stringify(candidatesForPrompt, null, 2)}

[응답 형식 규칙]
- 반드시 아래 JSON 객체만 순수 JSON으로 반환하세요 (마크다운 설명 금지).
- \`candidateId\`는 반드시 위 후보 목록에 존재하는 id여야 하며 중복 선택하지 마세요.
- \`roomBasis\`: 선택한 객실 수 기준 및 추천 객실 타입 라벨을 짧게 표기 (예: "${rooms >= 2 ? `트윈 ${rooms}실 합계` : adults >= 3 ? `${adults}인 화실·패밀리 1실` : "더블·트윈 1실"}").
- \`distanceFromBase\`: 지정된 거점("${rawCity}") 중심지·주요 역으로부터의 실제 거리 및 도보 시간을 짧게 표기 (예: "스스키노역 도보 4분 · 320m", "조잔케이 온천가 도보 3분 · 250m").
- \`parkingNote\`: 실제 주차 조건과 예상 요금 1줄 (예: "무료 주차", "부설 유료 주차(1박 약 1,800엔)", "인근 유료 주차").
- \`reason\`: 한국어로 정확히 2줄 요약(줄바꿈 \\n 포함, 객실 구성·${rooms}객실 합계 기준·위치 접근성·주차·동선 관점을 구체적으로)으로 작성하세요.

{
  "summary": "요약 1줄",
  "recommendations": [
    {
      "rank": 1,
      "candidateId": 1,
      "score": 92,
      "roomBasis": "${rooms >= 2 ? `트윈 ${rooms}실 합계` : adults >= 3 ? `${adults}인 패밀리 1실` : "트윈 1실"}",
      "distanceFromBase": "스스키노역 도보 4분 · 320m",
      "parkingNote": "부설 유료 주차(1박 약 1,800엔)",
      "reason": "1줄 요약\\n2줄 요약"
    }
  ]
}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        recommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              rank: { type: Type.INTEGER },
              candidateId: { type: Type.INTEGER },
              score: { type: Type.INTEGER },
              roomBasis: { type: Type.STRING },
              distanceFromBase: { type: Type.STRING },
              parkingNote: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["rank", "candidateId", "score", "roomBasis", "distanceFromBase", "reason"],
          },
        },
      },
      required: ["summary", "recommendations"],
    };

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed: rawParsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
      models: ITINERARY_MODELS,
      contents: prompt,
      useSearchTool: true,
      responseSchema,
      temperature: 0.2,
      timeoutMs: 90000,
      logTag: "Hotel AI",
      validate: (json) =>
        (Array.isArray(json) && json.length > 0) ||
        Boolean(json && Array.isArray(json.recommendations) && json.recommendations.length > 0),
    });

    const parsed = Array.isArray(rawParsed)
      ? { summary: "", recommendations: rawParsed }
      : rawParsed;

    const candidateMap = new Map(candidates.map((c) => [c.id, c]));
    const usedIds = new Set();
    const recommendations = [];
    const defaultBasis = rooms >= 2 ? `${rooms}객실 합계` : adults >= 3 ? `${adults}인 1실` : "1객실";

    for (const rec of parsed.recommendations) {
      let cand = candidateMap.get(Number(rec.candidateId));
      if (!cand && rec.name) {
        const recNameLower = String(rec.name).trim().toLowerCase();
        cand = candidates.find(
          (c) =>
            !usedIds.has(c.id) &&
            (c.name.toLowerCase() === recNameLower ||
              c.name.toLowerCase().includes(recNameLower) ||
              recNameLower.includes(c.name.toLowerCase()))
        );
      }
      if (!cand || usedIds.has(cand.id)) continue;
      usedIds.add(cand.id);

      const parkingNote = String(rec.parkingNote || "").trim();
      recommendations.push({
        rank: recommendations.length + 1,
        score: Math.max(0, Math.min(100, Math.round(Number(rec.score) || 80))),
        name: cand.name,
        parkingLabel: cand.parkingLabel,
        parkingNote,
        roomBasis: String(rec.roomBasis || defaultBasis).trim(),
        rooms,
        distanceFromBase: String(rec.distanceFromBase || "").trim(),
        rating: cand.rating,
        reviews: cand.reviews,
        hotelClass: cand.hotelClass,
        totalPrice: cand.totalPrice,
        avgPerNightPrice: cand.avgPerNightPrice,
        perPersonPrice: cand.perPersonPrice,
        nightsCount,
        link: cand.link,
        reason: String(rec.reason || "").trim(),
      });

      if (recommendations.length >= 5) break;
    }

    if (recommendations.length === 0 && candidates.length > 0) {
      const fallbackCandidates = [...candidates]
        .sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.totalPrice - b.totalPrice)
        .slice(0, 5);
      fallbackCandidates.forEach((cand, idx) => {
        recommendations.push({
          rank: idx + 1,
          score: Math.max(70, 90 - idx * 4),
          name: cand.name,
          parkingLabel: cand.parkingLabel,
          parkingNote: cand.parkingLabel,
          roomBasis: defaultBasis,
          rooms,
          distanceFromBase: cand.locationHint || rawCity,
          rating: cand.rating,
          reviews: cand.reviews,
          hotelClass: cand.hotelClass,
          totalPrice: cand.totalPrice,
          avgPerNightPrice: cand.avgPerNightPrice,
          perPersonPrice: cand.perPersonPrice,
          nightsCount,
          link: cand.link,
          reason: `${rawCity} 인근 조회 후보 중 평점 및 요금 가성비가 우수한 숙소입니다.\n위치와 주차 조건(${cand.parkingLabel})을 확인해 보세요.`,
        });
      });
    }

    return res.json({
      ok: true,
      adults,
      rooms,
      nightsCount,
      modelUsed,
      thinkingLevel,
      usedModel,
      totalFound: candidates.length,
      summary: String(parsed.summary || "").trim(),
      recommendations,
    });
  } catch (err) {
    console.error("[/api/recommend-hotels] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "AI 맞춤 숙소 추천 중 오류가 발생했습니다.",
    });
  }
});

const VISUAL_DAY_COLORS = [
  "Steel Blue (#2B6CB0)",
  "Forest Green (#2F855A)",
  "Warm Orange (#DD6B20)",
  "Royal Purple (#6B46C1)",
  "Coral Red (#E53E3E)",
];

function getVisualDayColorName(dayNum) {
  const idx = Math.max(0, (Number(dayNum) || 1) - 1);
  return VISUAL_DAY_COLORS[idx % VISUAL_DAY_COLORS.length];
}

function buildFallbackVisualLayout({
  title,
  destination,
  tripNights,
  tripDays,
  transport,
  daySummaries,
}) {
  const destShort = String(destination || "여행").trim().slice(0, 6);
  const durShort = tripNights > 0 ? `${tripNights}박 ${tripDays}일` : `${tripDays}일`;
  const mainTitle = String(title || `${destShort} ${durShort} 일정 지도`).trim().slice(0, 12);
  const subTitle = `${destShort} 핵심 명소와 맛집 동선`.slice(0, 20);

  const days = (Array.isArray(daySummaries) ? daySummaries : []).slice(0, 5).map((d, idx) => {
    const dayNum = Number(d.day) || idx + 1;
    const spots = (Array.isArray(d.spots) ? d.spots : []).slice(0, 7).map((s, sIdx) => ({
      order: sIdx + 1,
      shortName: String(s.place || "방문지").replace(/\(.*?\)/g, "").trim().slice(0, 7) || "방문지",
      shortNote: String(s.memo || (s.time ? `${s.time} 방문` : "추천 코스")).trim().slice(0, 6),
      iconType: "camera",
    }));
    return {
      dayLabel: `DAY ${dayNum}`,
      themeTitle: `${destShort} ${dayNum}일차 코스`.slice(0, 10),
      colorName: getVisualDayColorName(dayNum),
      stops: spots,
    };
  });

  const allStops = days.flatMap((d) => d.stops.map((s) => s.shortName));
  const highlightCards = [...new Set(allStops)].slice(0, 4);
  while (highlightCards.length < 3 && destShort) {
    highlightCards.push(destShort);
  }

  return {
    mainTitle,
    subTitle,
    days,
    highlightCards: highlightCards.slice(0, 4),
    travelTips: [
      `${transport || "대중교통"} 동선 우선 배치`.slice(0, 15),
      "인기 식당 오픈런 추천".slice(0, 15),
      "영업시간·휴무 사전 확인".slice(0, 15),
    ],
  };
}

async function designEditorialVisualLayout(ai, context) {
  const {
    mode,
    title,
    destination,
    startDate,
    endDate,
    tripNights,
    tripDays,
    adults,
    transport,
    confirmedHotels,
    daySummaries,
    totalExpenses,
  } = context;

  const prompt = `당신은 한국 유명 여행 매거진의 에디토리얼 인포그래픽 아트 디렉터입니다.
아래 사용자의 여행 일정 데이터를 분석해, 이미지 생성 AI(나노바나나)가 한글 오타나 뭉개짐 없이 선명하게 그릴 수 있도록 핵심 텍스트를 극도로 간결하고 감각적인 시각 레이아웃 JSON으로 정제해 주세요.

[원본 여행 데이터]
- 여행 유형: ${mode === "domestic" ? "국내여행" : "해외여행"}
- 원본 제목: ${title || "미입력"}
- 여행지: ${destination || "미지정"}
- 기간: ${startDate && endDate ? `${startDate} ~ ${endDate}` : `${tripNights}박 ${tripDays}일`} (${tripNights}박 ${tripDays}일)
- 인원: 성인 ${adults}명
- 이동수단: ${transport || "자유 이동"}
- 확정 숙소: ${Array.isArray(confirmedHotels) && confirmedHotels.length > 0 ? confirmedHotels.map((h) => `${h.label} ${h.name}`).join(", ") : "미지정"}
- 현재 경비 합계: ${Number(totalExpenses || 0) > 0 ? `${Number(totalExpenses).toLocaleString("ko-KR")}원` : "미집계"}
- 일차별 원본 일정:
${JSON.stringify(daySummaries, null, 2)}

[정제 규칙 — 글자 수 제한 엄수]
1. mainTitle: 한글 12자 이내의 굵고 임팩트 있는 제목 (예: "강릉 2박 3일 일정 지도", "삿포로 4박 5일 일정 지도")
2. subTitle: 한글 20자 이내의 감성 1줄 부제 (예: "바다, 카페, 맛집, 드라이브까지 알차게!")
3. days: 최대 5일차까지 정리.
   - dayLabel: "DAY 1", "DAY 2", ...
   - themeTitle: 한글 10자 이내 코스 테마 (예: "강릉 시내 중심 코스", "동해안 드라이브 코스")
   - colorName: Day 1="Steel Blue (#2B6CB0)", Day 2="Forest Green (#2F855A)", Day 3="Warm Orange (#DD6B20)", Day 4="Royal Purple (#6B46C1)", Day 5="Coral Red (#E53E3E)"
   - stops: 각 일차 핵심 방문지 최대 6~7개 (너무 많으면 글자가 작아지므로 핵심 위주 압축)
     * order: 1, 2, 3...
     * shortName: 한글 2~7자 이내로 다듬은 핵심 장소명 (괄호·수식어 제거, 예: "초당순두부", "안목해변 카페거리", "오타루 운하")
     * shortNote: 한글 6자 이내 핵심 한마디 (예: "점심 추천", "바다 산책", "숙소 휴식")
     * iconType: 영문 1단어 아이콘 키워드 (train, food, beach, coffee, lake, hotel, sunrise, art, market, shopping, camera, hot_spring 중 택 1)
4. highlightCards: 우측 지도 가장자리 폴라로이드 사진 카드로 띄울 대표 명소 3~4곳의 shortName 배열
5. travelTips: 우측 하단 '여행 TIP' 박스에 들어갈 한글 15자 이내 핵심 팁 정확히 3줄 배열 (이동수단·예약·시간대 팁 반영)

반드시 순수 JSON만 반환하세요.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      mainTitle: { type: Type.STRING },
      subTitle: { type: Type.STRING },
      days: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            dayLabel: { type: Type.STRING },
            themeTitle: { type: Type.STRING },
            colorName: { type: Type.STRING },
            stops: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  order: { type: Type.INTEGER },
                  shortName: { type: Type.STRING },
                  shortNote: { type: Type.STRING },
                  iconType: { type: Type.STRING },
                },
                required: ["order", "shortName", "shortNote", "iconType"],
              },
            },
          },
          required: ["dayLabel", "themeTitle", "colorName", "stops"],
        },
      },
      highlightCards: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      travelTips: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
    },
    required: ["mainTitle", "subTitle", "days", "highlightCards", "travelTips"],
  };

  for (const modelName of ITINERARY_MODELS) {
    try {
      const artThinkingLevel = resolveGeminiThinkingLevel(modelName);
      console.log(`[Art Director AI] 1단계 레이아웃 설계 시도: ${modelName} (thinkingLevel=${artThinkingLevel})`);
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema,
          temperature: 0.25,
          thinkingConfig: { thinkingLevel: artThinkingLevel },
        },
      });
      const parsed = extractJsonFromText(response.text);
      if (!parsed || !Array.isArray(parsed.days) || parsed.days.length === 0) {
        throw new Error("아트 디렉터 JSON에 days 배열이 없습니다.");
      }
      const isFallback = modelName !== ITINERARY_MODELS[0];
      console.log(
        `[Art Director AI] 응답 완료 - 사용 모델: ${modelName}${isFallback ? ` (폴백: ${ITINERARY_MODELS[0]} -> ${modelName})` : ""}, thinkingLevel: ${artThinkingLevel}`
      );

      const days = parsed.days.slice(0, 5).map((d, dIdx) => {
        const dayNum = dIdx + 1;
        const stops = (Array.isArray(d.stops) ? d.stops : []).slice(0, 7).map((s, sIdx) => ({
          order: Number(s.order) || sIdx + 1,
          shortName: String(s.shortName || "방문지").trim().slice(0, 9),
          shortNote: String(s.shortNote || "").trim().slice(0, 8),
          iconType: String(s.iconType || "camera").trim(),
        }));
        return {
          dayLabel: `DAY ${dayNum}`,
          themeTitle: String(d.themeTitle || `${dayNum}일차 코스`).trim().slice(0, 12),
          colorName: getVisualDayColorName(dayNum),
          stops,
        };
      });

      const highlightCards = (Array.isArray(parsed.highlightCards) ? parsed.highlightCards : [])
        .map((s) => String(s || "").trim().slice(0, 9))
        .filter(Boolean)
        .slice(0, 4);

      const travelTips = (Array.isArray(parsed.travelTips) ? parsed.travelTips : [])
        .map((s) => String(s || "").trim().slice(0, 18))
        .filter(Boolean)
        .slice(0, 3);

      return {
        layout: {
          mainTitle: String(parsed.mainTitle || `${destination || "여행"} 일정 지도`).trim().slice(0, 15),
          subTitle: String(parsed.subTitle || "").trim().slice(0, 24),
          days,
          highlightCards: highlightCards.length >= 3 ? highlightCards : buildFallbackVisualLayout(context).highlightCards,
          travelTips: travelTips.length === 3 ? travelTips : buildFallbackVisualLayout(context).travelTips,
        },
        artDirectorModel: modelName,
      };
    } catch (err) {
      console.warn(`[Art Director AI] 모델 ${modelName} 실패:`, err.message);
    }
  }

  return {
    layout: buildFallbackVisualLayout(context),
    artDirectorModel: "deterministic-fallback",
  };
}

function buildItineraryVisualPrompt(layoutData, context) {
  const {
    destination,
    startDate,
    endDate,
    tripNights,
    tripDays,
    adults,
    transport,
    confirmedHotels,
    totalExpenses,
    style,
    aspectRatio,
  } = context;

  const safeDest = String(destination || layoutData.mainTitle || "Travel Destination").trim();
  const dateBadge = startDate && endDate ? `${startDate} ~ ${endDate}` : `${tripNights}박 ${tripDays}일`;
  const durationLabel = tripNights > 0 ? `${tripNights}박 ${tripDays}일` : `${tripDays}일`;
  const expenseText = Number(totalExpenses || 0) > 0 ? `${Number(totalExpenses).toLocaleString("ko-KR")}원` : "";

  const dayTimelineSpec = layoutData.days
    .map((d) => {
      const stopLines = d.stops
        .map(
          (s) =>
            `    - Circle number "${s.order}" | Place name "${s.shortName}" | Subtext "${s.shortNote}" | mini line icon: ${s.iconType} | small square rounded photo thumbnail of ${s.shortName} (clean photo without extra text overlay inside the thumbnail)`
        )
        .join("\n");
      return `  * ${d.dayLabel} (${d.colorName}) — Theme: "${d.themeTitle}"\n${stopLines}`;
    })
    .join("\n");

  const legendSpec = layoutData.days
    .map((d) => `  - Colored line & pill [${d.colorName}]: ${d.dayLabel} · ${d.themeTitle}`)
    .join("\n");

  const highlightSpec = layoutData.highlightCards
    .map((spot, i) => `  - Polaroid ${i + 1}: scenic photo of "${spot}" with neat Korean caption "${spot}"`)
    .join("\n");

  const tipsSpec = layoutData.travelTips
    .map((tip) => `  - ✓ ${tip}`)
    .join("\n");

  const typographyRules = `TYPOGRAPHY & QUALITY RULES:
- Render every Korean Hangul character with sharp, clean, modern sans-serif typography (Pretendard / Noto Sans KR style).
- Every Korean label must match the exact Korean strings provided above. Do NOT draw square brackets "[ ]" or "#" symbols around place names or numbers. No gibberish text, no overlapping labels, no distorted letters, no broken strokes.
- No watermarks, no UI browser frames, crisp print-ready editorial balance and generous breathing room.`;

  if (style === "infographic") {
    const hotelSummary = Array.isArray(confirmedHotels) && confirmedHotels.length > 0
      ? confirmedHotels.slice(0, 2).map((h) => `${h.label}: ${String(h.name || "").slice(0, 14)}`).join(" / ")
      : "";

    return `Create a high-resolution Korean editorial travel itinerary infographic brochure (${aspectRatio} aspect ratio).

BACKGROUND & AESTHETIC:
- Warm ivory/off-white textured paper background (#FAF8F5) with refined 2-column editorial card grid, crisp vector line art, subtle pastel accents, and ample clean margins.

TOP HEADER:
- Centered bold dark-charcoal Korean title: "${layoutData.mainTitle}"
- Clean Korean subtitle directly underneath: "${layoutData.subTitle}"
- Sleek pill metadata strip: "${dateBadge} · ${durationLabel} · 성인 ${adults}명 · ${transport || "자유 이동"}"

TWO-COLUMN EDITORIAL CARD GRID:
- Organize the Day cards cleanly across a balanced 2-column grid:
${dayTimelineSpec}
- Each Day card features a colored pill header matching its assigned Day color, bold Korean theme title, vertical dotted connector, circular colored number badges (1, 2, 3...), cute minimalist vector line icons, and small circular/rounded-square scenic photo thumbnails next to each stop with neat gray Korean subtext underneath.

BOTTOM SUMMARY & TIP BAR:
- Left bottom summary badge box: Transport "${transport || "자유 이동"}"${hotelSummary ? `, Stay "${hotelSummary}"` : ""}${expenseText ? `, Budget "${expenseText}"` : ""}.
- Right bottom rounded white card titled "여행 TIP" with 3 green checkmark (✓) lines:
${tipsSpec}

${typographyRules}`;
  }

  if (style === "poster") {
    return `Create a high-resolution, sophisticated Korean luxury travel magazine cover poster (${aspectRatio} aspect ratio, Monocle / Kinfolk editorial aesthetic).

HERO VISUAL & COMPOSITION:
- Full-bleed atmospheric, breathtaking scenic watercolor-meets-editorial illustration of ${safeDest} with rich natural lighting, balanced negative space at the top for crisp typography, and refined warm tones.

TOP MAGAZINE MASTHEAD & TITLE:
- Prominent, refined bold Korean editorial title at top: "${layoutData.mainTitle}"
- Elegant smaller Korean subtitle underneath: "${layoutData.subTitle}"
- Minimalist pill tag: "${dateBadge} · ${durationLabel} · ${safeDest}"

POLAROID COLLAGE & KEY TIMELINE BAR:
- Arrange a tasteful collage of 4 crisp white-bordered Polaroid photo cards with slight natural tilt along the mid-right/lower area:
${highlightSpec}
- Along the bottom margin, place a clean translucent cream editorial bar summarizing the core day-by-day route pills:
${legendSpec}
- Include a tiny neat corner note box with:
${tipsSpec}

${typographyRules}`;
  }

  // Default & flagship style: 🗺️ 감성 일러스트 여행 지도 (Editorial Map)
  return `Create a high-resolution Korean editorial illustrated travel itinerary map poster (${aspectRatio} aspect ratio).

CANVAS & BACKGROUND TONE:
- Warm cream/off-white textured paper background (#FAF8F5), clean editorial Korean travel infographic poster style, crisp vector line art mixed with soft pastel watercolor map textures, ultra-clean flat typography, ample whitespace, and high legibility.

TOP HEADER:
- Top centered bold dark-charcoal Korean title: "${layoutData.mainTitle}" with a small minimalist hand-drawn wave/landmark doodle on the right.
- Clean smaller Korean subtitle directly below: "${layoutData.subTitle}"

LEFT 40% AREA (VERTICAL DAY-BY-DAY TIMELINE PANEL):
- Vertically stacked Day blocks with generous vertical spacing:
${dayTimelineSpec}
- Each Day header has a rounded colored pill badge ("DAY 1" in Steel Blue #2B6CB0, "DAY 2" in Forest Green #2F855A, "DAY 3" in Warm Orange #DD6B20, etc.) next to bold dark Korean theme text.
- Inside each Day block, a vertical dotted timeline connects circular colored number badges (1, 2, 3...).
- Each stop row displays: [Colored Number Circle] [Bold Korean shortName] --- [Minimalist cute line icon] | [Small square rounded photo thumbnail of that exact spot], with tiny neat gray Korean subtext underneath.

RIGHT 60% AREA (GEOGRAPHICAL ILLUSTRATED MAP & ROUTE):
- Draw a clean, geographically recognizable pastel illustrated map of ${safeDest} (soft pale-beige/mint landmass, light sky-blue sea/river/lake, subtle road lines).
- TOP-RIGHT LEGEND CARD: A neat white rounded box titled "전체 이동 동선 한눈에 보기" showing colored line legend items:
${legendSpec}
- COLORED ROUTES & NUMBERED PINS ON THE MAP: Smooth color-coded route curves with directional arrows matching each Day's exact color, connecting circular numbered pins (1, 2, 3...) placed at their real geographical locations on the map, each labeled with crisp Korean text and a tiny line icon.
- RIGHT-EDGE POLAROID HIGHLIGHTS: Place clean white-bordered Polaroid photo cards along the right edge showing scenic photos with neat Korean captions underneath:
${highlightSpec}
- BOTTOM-RIGHT TRAVEL TIP CARD: A clean white rounded card in the bottom-right corner titled "여행 TIP" with 3 green checkmark (✓) bullet lines and a cute minimalist camera illustration in the corner:
${tipsSpec}

${typographyRules}`;
}

app.post("/api/visualize-itinerary", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const {
      mode = "overseas",
      title = "",
      destination = "",
      startDate = "",
      endDate = "",
      tripNights = 0,
      tripDays = 1,
      adults: rawAdults = 1,
      transport = "",
      confirmedHotels = [],
      daySummaries = [],
      totalExpenses = 0,
      style = "map",
      aspectRatio: rawAspectRatio = "3:4",
    } = req.body || {};

    if (!Array.isArray(daySummaries) || daySummaries.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "시각화할 일차별 일정이 없습니다. 먼저 일정을 추가하거나 AI로 생성해 주세요.",
      });
    }

    const validStyle = ["map", "infographic", "poster"].includes(style) ? style : "map";
    const aspectRatio = rawAspectRatio === "16:9" ? "16:9" : "3:4";
    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });

    // [1단계] 아트 디렉터 AI로 시각 레이아웃 데이터 정제
    const visualContext = {
      mode,
      title,
      destination,
      startDate,
      endDate,
      tripNights,
      tripDays,
      adults,
      transport,
      confirmedHotels,
      daySummaries,
      totalExpenses,
      style: validStyle,
      aspectRatio,
    };
    const { layout, artDirectorModel } = await designEditorialVisualLayout(ai, visualContext);

    // [2단계] 정제된 레이아웃 데이터로 정밀 에디토리얼 프롬프트 구성 및 나노바나나 렌더링
    const designPrompt = buildItineraryVisualPrompt(layout, visualContext);

    let imageBase64 = "";
    let imageMime = "image/png";
    let modelUsed = "";
    let lastError = null;

    for (const modelName of NANO_BANANA_MODELS) {
      const tryConfigs =
        modelName === "gemini-3.1-flash-image-preview"
          ? [{ aspectRatio, imageSize: "2K" }, { aspectRatio }]
          : [{ aspectRatio }];

      for (const imgCfg of tryConfigs) {
        try {
          console.log(
            `[Nano Banana] 2단계 이미지 생성 시도: ${modelName} (style=${validStyle}, imageConfig=${JSON.stringify(imgCfg)})`
          );
          const response = await ai.models.generateContent({
            model: modelName,
            contents: designPrompt,
            config: {
              responseModalities: ["TEXT", "IMAGE"],
              imageConfig: imgCfg,
            },
          });

          const parts = response?.candidates?.[0]?.content?.parts || [];
          const imgPart = parts.find((p) => p.inlineData && p.inlineData.data);
          if (!imgPart) {
            throw new Error("모델 응답에 이미지 데이터가 포함되지 않았습니다.");
          }

          imageBase64 = imgPart.inlineData.data;
          imageMime = imgPart.inlineData.mimeType || "image/png";
          modelUsed = modelName;
          const isFallback = modelName !== NANO_BANANA_MODELS[0];
          console.log(
            `[Nano Banana] 응답 완료 - 사용 모델: ${modelName}${isFallback ? ` (폴백: ${NANO_BANANA_MODELS[0]} -> ${modelName})` : ""}, thinkingLevel: default`
          );
          break;
        } catch (err) {
          console.warn(`[Nano Banana] ${modelName} (${JSON.stringify(imgCfg)}) 실패:`, err.message);
          lastError = err;
          // 429 할당량 오류나 인증 오류는 imageSize만 빼고 재시도해도 동일하므로 즉시 다음 모델로 이동
          const msg = String(err?.message || "");
          if (err?.status === 429 || /RESOURCE_EXHAUSTED|quota|API_KEY/i.test(msg)) {
            break;
          }
        }
      }

      if (imageBase64) break;
    }

    if (!imageBase64) {
      throw lastError || new Error("나노바나나 일정 이미지 생성에 실패했습니다.");
    }

    fs.mkdirSync(GENERATED_VISUALS_DIR, { recursive: true });
    const ext = imageMime.includes("jpeg") || imageMime.includes("jpg") ? "jpg" : "png";
    const filename = `trip_${Date.now()}.${ext}`;
    const filePath = path.join(GENERATED_VISUALS_DIR, filename);
    fs.writeFileSync(filePath, Buffer.from(imageBase64, "base64"));

    const createdAt = new Date().toISOString();
    const imageDataUrl = `data:${imageMime};base64,${imageBase64}`;
    return res.json({
      ok: true,
      artDirectorModel,
      modelUsed,
      thinkingLevel: "default",
      usedModel: formatUsedModelLabel(modelUsed),
      imageUrl: `/generated-visuals/${filename}`,
      imageDataUrl,
      style: validStyle,
      aspectRatio,
      createdAt,
      layout,
    });
  } catch (err) {
    console.error("[/api/visualize-itinerary] Error:", err);
    const rawMsg = String(err?.message || "");
    const isQuotaError = err?.status === 429 || /RESOURCE_EXHAUSTED|quota|limit:\s*0/i.test(rawMsg);
    const friendlyMsg = isQuotaError
      ? "현재 GEMINI_API_KEY의 이미지 생성(Nano Banana) 무료 할당량이 소진되었거나 비활성화(limit: 0) 상태입니다. Google AI Studio에서 결제(Pay-as-you-go)를 연결하거나 할당량이 있는 키를 .env에 설정해 주세요."
      : rawMsg || "일정 시각화 이미지 생성 중 오류가 발생했습니다.";
    return res.status(isQuotaError ? 429 : 500).json({
      ok: false,
      error: friendlyMsg,
    });
  }
});

app.post("/api/analyze-hotel-screenshots", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const body = req.body || {};
    const images = body.images ?? [];
    const travelMode = body.travelMode ?? "domestic";
    const city = body.city ?? body.area ?? "";
    const checkInDate = String(body.checkInDate ?? body.checkIn ?? "").trim();
    const checkOutDate = String(body.checkOutDate ?? body.checkOut ?? "").trim();
    const nightLabel = body.nightLabel ?? "";
    const isConsecutiveStay = Boolean(body.isConsecutiveStay);
    const rawAdults = body.adults ?? 1;
    const rawRooms = body.rooms ?? body.roomCount ?? 1;
    const rawNightsCount = body.nightsCount;
    const concept = body.concept ?? "";
    const parkingPref = String(body.parkingPref ?? body.parking ?? "any").trim() || "any";
    const daySchedules = body.daySchedules ?? [];
    const nextDaySchedules = body.nextDaySchedules ?? [];

    if (!Array.isArray(images) || images.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "분석할 숙소 스크린샷 이미지를 1장 이상 첨부해 주세요.",
      });
    }

    const validImages = images
      .slice(0, 6)
      .map((img) => {
        const mimeType = typeof img?.mimeType === "string" && img.mimeType.startsWith("image/")
          ? img.mimeType
          : "image/png";
        const rawData = typeof img?.data === "string" ? img.data.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim() : "";
        return rawData ? { inlineData: { mimeType, data: rawData } } : null;
      })
      .filter(Boolean);

    if (validImages.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "유효한 숙소 이미지 데이터가 없습니다. PNG 또는 JPG 스크린샷을 다시 첨부해 주세요.",
      });
    }

    const adults = Math.max(1, Math.min(8, Math.round(Number(rawAdults) || 1)));
    const rooms = Math.max(1, Math.min(4, Math.round(Number(rawRooms) || 1)));
    let nightsCount = 1;
    if (/^\d{4}-\d{2}-\d{2}$/.test(checkInDate) && /^\d{4}-\d{2}-\d{2}$/.test(checkOutDate)) {
      const inD = new Date(`${checkInDate}T00:00:00`);
      const outD = new Date(`${checkOutDate}T00:00:00`);
      nightsCount = Math.max(1, Math.round((outD.getTime() - inD.getTime()) / 86400000));
    }
    const computedNights = Math.max(1, nightsCount);
    if (Number(rawNightsCount) > 0) {
      nightsCount = Math.max(1, Number(rawNightsCount) || computedNights);
    }
    const roomOccupancyDesc =
      rooms === 1
        ? `성인 ${adults}명 · 1객실 (${adults}인 1실)`
        : adults % rooms === 0
          ? `성인 ${adults}명 · ${rooms}객실 (${adults / rooms}인×${rooms}실)`
          : `성인 ${adults}명 · ${rooms}객실 (1실당 약 ${(adults / rooms).toFixed(1)}명)`;
    const targetCity = String(city).trim();
    const conceptStr = String(concept).trim();
    const isDomestic = travelMode === "domestic";
    const parkingPrefText =
      parkingPref === "free_first"
        ? "무료 주차 우선 (자차/렌터카 여행)"
        : parkingPref === "required"
          ? "주차 가능 필수 (유료 포함)"
          : "주차 상관없음";

    const dayScheduleText = Array.isArray(daySchedules) && daySchedules.length > 0
      ? daySchedules.map((s) => `${s.time || "시간미정"} ${s.place}`).join(" → ")
      : "등록된 일정 없음";
    const nextDayScheduleText = Array.isArray(nextDaySchedules) && nextDaySchedules.length > 0
      ? nextDaySchedules.map((s) => `${s.time || "시간미정"} ${s.place}`).join(" → ")
      : "등록된 일정 없음";

    const prompt = `당신은 여기어때·야놀자·네이버 호텔·아고다·부킹닷컴 등의 숙소 검색 화면 스크린샷을 정확히 판독하는 한국인 여행자용 숙소 가성비 분석 전문가입니다.
첨부된 ${validImages.length}장의 숙소 스크린샷에서 모든 숙소 정보를 읽어내고, 아래 사용자 조건에 맞춰 100점 만점 '체급 내 가성비 점수'를 매겨 TOP 1~5 추천 목록을 생성해 주세요.

[사용자 숙소 조건]
- 여행 유형: ${isDomestic ? "국내여행" : "해외여행"}
- 숙박 대상: ${nightLabel || "1박"} (${checkInDate && checkOutDate ? `${checkInDate} ~ ${checkOutDate}` : "날짜 미지정"})
- 숙박 지역: ${targetCity || "스크린샷 기준"}
- 투숙 인원 및 객실 수: ${roomOccupancyDesc}
- 원하는 숙소 컨셉: ${conceptStr || "위치 좋고 깔끔한 가성비 숙소"}
- 주차 조건: ${parkingPrefText}
- 해당 날짜(Day N) 일정: ${dayScheduleText}
- 다음 날(Day N+1) 일정: ${nextDayScheduleText}

[필수 분석 규칙]
1. [다중 이미지 통합 및 중복 제거]: 여러 장의 스크린샷에 중복으로 찍힌 동일 숙소는 하나로 통합하세요.
2. [객실 수 기준 요금 판별 및 자동 환산 — 최우선]:
   - 스크린샷의 표시 요금(숙박/대실 중 반드시 '숙박' 요금 기준, 쿠폰가/세금포함 문맥 확인)이 **'1객실 기준'인지**, 아니면 이미 **'${rooms}객실 합계(또는 전체 객실 총액)' 기준**인지 화면 문구(예: "1객실", "객실당", "총 2객실", "성인 N명 기준")로 먼저 정확히 판별하세요.
   - 판별 결과를 \`priceBasisDetected\`에 \`"per_room"\`(1객실 기준 캡처) 또는 \`"total_all_rooms"\`(이미 ${rooms}객실 전체 총액 캡처)로 기록하고, 1객실 금액이 확인되면 \`singleRoomPrice\`(원 정수)에 담으세요.
   - 만약 스크린샷 요금이 \`"per_room"\`(1객실 기준)이고 현재 설정이 **${rooms}객실**(${rooms >= 2 ? "다객실 환산 필요" : "1객실"})이라면, \`totalPrice\`는 반드시 **\`singleRoomPrice × ${rooms}\`으로 환산한 ${rooms}객실 전체 총액**으로 통일해 산출하세요! (이미 \`"total_all_rooms"\`로 캡처된 경우는 절대 중복 곱셈하지 마세요.)
   - \`perPersonPrice\`는 통일된 \`totalPrice ÷ ${adults}\`로 계산하고, \`roomBasis\`에 산출 기준(예: "${rooms >= 2 ? `트윈 ${rooms}실 합계 (1실당 요금×${rooms} 환산)` : `${adults}인 1실 기준`}")을 짧게 표기하세요.
3. [주차 분류]: 화면의 주차/발렛/무료주차 표기나 숙소 유형 문맥을 반영해 parkingLabel을 반드시 "무료 주차", "주차 가능", "주차 확인 필요" 중 하나로 분류하세요.
4. [체급 내 가성비 & 동선]: 무조건 최저가가 아니라 요청 컨셉(${conceptStr || "일반 숙소"}) 동급 시세 대비 시설·평점·리뷰 수·주차·일정 동선 편의성을 종합해 100점 만점 점수와 한국어 2줄 추천 이유(줄바꿈 \\n 포함, ${rooms}객실 환산/적합성 언급)를 작성하세요.

[응답 형식]: 반드시 순수 JSON만 반환하세요.`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        totalExtractedCount: { type: Type.INTEGER },
        recommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              rank: { type: Type.INTEGER },
              score: { type: Type.INTEGER },
              name: { type: Type.STRING },
              parkingLabel: { type: Type.STRING },
              priceBasisDetected: { type: Type.STRING },
              singleRoomPrice: { type: Type.INTEGER },
              roomBasis: { type: Type.STRING },
              rating: { type: Type.NUMBER },
              reviews: { type: Type.INTEGER },
              totalPrice: { type: Type.INTEGER },
              perPersonPrice: { type: Type.INTEGER },
              reason: { type: Type.STRING },
            },
            required: [
              "rank",
              "score",
              "name",
              "parkingLabel",
              "priceBasisDetected",
              "roomBasis",
              "totalPrice",
              "perPersonPrice",
              "reason",
            ],
          },
        },
      },
      required: ["summary", "recommendations"],
    };

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed: rawParsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
      models: ITINERARY_MODELS,
      contents: [{ text: prompt }, ...validImages],
      responseSchema,
      temperature: 0.2,
      timeoutMs: 75000,
      logTag: "Hotel Screenshot AI",
      validate: (json) =>
        (Array.isArray(json) && json.length > 0) ||
        Boolean(json && Array.isArray(json.recommendations) && json.recommendations.length > 0),
    });
    const parsed = Array.isArray(rawParsed)
      ? { summary: "", totalExtractedCount: rawParsed.length, recommendations: rawParsed }
      : rawParsed;

    const seen = new Set();
    const recommendations = [];

    for (const item of parsed.recommendations) {
      const name = String(item.name || "").trim();
      if (!name) continue;

      const priceBasis = String(item.priceBasisDetected || "").trim();
      const singleRoomPrice = Math.round(Number(item.singleRoomPrice) || 0);
      let totalPrice = Math.round(Number(item.totalPrice) || 0);
      let perPersonPrice = Math.round(Number(item.perPersonPrice) || 0);

      // AI가 1실 요금으로 판별했으나 totalPrice에 객실 수를 아직 곱하지 않은 경우 서버에서 보정
      if (rooms >= 2 && priceBasis === "per_room") {
        if (singleRoomPrice > 0 && (totalPrice <= 0 || Math.abs(totalPrice - singleRoomPrice) <= 100)) {
          totalPrice = Math.round(singleRoomPrice * rooms);
          perPersonPrice = Math.round(totalPrice / adults);
        } else if (singleRoomPrice <= 0 && totalPrice > 0 && perPersonPrice > 0 && Math.abs(totalPrice - perPersonPrice * adults) <= 500 && totalPrice * rooms !== totalPrice) {
          // totalPrice already normalized if perPersonPrice == totalPrice/adults, keep safe
        }
      }

      if (totalPrice <= 0 && singleRoomPrice > 0) totalPrice = Math.round(singleRoomPrice * rooms);
      if (totalPrice <= 0 && perPersonPrice > 0) totalPrice = Math.round(perPersonPrice * adults);
      if (totalPrice > 0) perPersonPrice = Math.round(totalPrice / adults);

      const dedupeKey = `${name.toLowerCase()}|${totalPrice}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const rawPark = String(item.parkingLabel || "").trim();
      const parkingLabel = rawPark.includes("무료")
        ? "무료 주차"
        : rawPark.includes("가능")
          ? "주차 가능"
          : "주차 확인 필요";

      const queryForLink = encodeURIComponent(targetCity ? `${targetCity} ${name}` : name);
      const link = isDomestic
        ? `https://map.naver.com/p/search/${queryForLink}`
        : `https://www.google.com/travel/hotels/${encodeURIComponent(targetCity || name)}?q=${encodeURIComponent(name)}`;

      const defaultBasis =
        rooms >= 2
          ? priceBasis === "per_room"
            ? `${rooms}객실 합계 (1실 기준 환산)`
            : `${rooms}객실 합계`
          : `${adults}인 1객실 기준`;

      recommendations.push({
        rank: recommendations.length + 1,
        score: Math.max(0, Math.min(100, Math.round(Number(item.score) || 80))),
        name,
        parkingLabel,
        roomBasis: String(item.roomBasis || defaultBasis).trim(),
        rooms,
        rating: typeof item.rating === "number" && item.rating > 0 ? Number(item.rating.toFixed(1)) : null,
        reviews: Number(item.reviews) || 0,
        totalPrice: totalPrice > 0 ? totalPrice : null,
        avgPerNightPrice: totalPrice > 0 ? Math.round(totalPrice / nightsCount) : null,
        perPersonPrice: perPersonPrice > 0 ? perPersonPrice : null,
        nightsCount,
        link,
        reason: String(item.reason || "").trim(),
      });

      if (recommendations.length >= 5) break;
    }

    if (recommendations.length === 0) {
      return res.status(404).json({
        ok: false,
        error: "스크린샷에서 숙소 정보를 찾지 못했습니다. 숙소명과 가격이 잘 보이는 화면을 캡처해 다시 올려 주세요.",
      });
    }

    return res.json({
      ok: true,
      source: "screenshots",
      adults,
      rooms,
      nightsCount,
      modelUsed,
      thinkingLevel,
      usedModel,
      totalFound: Math.max(Number(parsed.totalExtractedCount) || 0, recommendations.length),
      summary: String(parsed.summary || "").trim(),
      recommendations,
    });
  } catch (err) {
    console.error("[/api/analyze-hotel-screenshots] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "숙소 스크린샷 분석 중 오류가 발생했습니다.",
    });
  }
});

app.post("/api/geocode-places", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({
        ok: false,
        error: ".env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const { city = "", travelMode = "overseas", places = [] } = req.body || {};
    if (!Array.isArray(places) || places.length === 0) {
      return res.json({ ok: true, results: [] });
    }

    const sanitizedPlaces = places.slice(0, 40).map((p, idx) => ({
      key: String(p?.key || idx),
      place: String(p?.place || "").trim(),
      note: String(p?.note || "").trim().slice(0, 80),
    })).filter((p) => p.place);

    if (sanitizedPlaces.length === 0) {
      return res.json({ ok: true, results: [] });
    }

    const targetCity = String(city || "").trim();
    const prompt = `당신은 전 세계 및 대한민국 여행지 지리 좌표(위도/경도) 전문가입니다.
아래 여행지(${targetCity || "입력된 장소 기준"}, ${travelMode === "domestic" ? "대한민국 국내" : "해외"})에 있는 각 장소의 실제 지리적 위도(lat)와 경도(lng)를 정확하게 찾아 JSON으로 반환해 주세요.

[중요 규칙]
1. 각 장소(식당·카페·명소·숙소·역 등)의 실제 위치 좌표를 개별적으로 반환하세요. 여러 장소에 같은 도시 중심 좌표를 복붙하지 마세요.
2. '숙소 체크인/복귀'처럼 특정 건물명이 불분명한 경우에만 해당 숙박 지역(${targetCity || "중심지"}) 내 현실적인 숙소 밀집 좌표를 반환하고, 실제로 존재하지 않거나 좌표를 전혀 알 수 없는 경우에만 lat, lng를 null로 반환하세요.
3. 입력된 key 값을 그대로 유지해 누락 없이 모두 반환하세요.

[좌표 조회 대상 장소 목록]
${JSON.stringify(sanitizedPlaces, null, 2)}

반드시 아래 JSON 형식만 반환하세요:
{
  "results": [
    { "key": "1:id", "lat": 37.7912, "lng": 128.9211 }
  ]
}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        results: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING },
              lat: { type: Type.NUMBER, nullable: true },
              lng: { type: Type.NUMBER, nullable: true },
            },
            required: ["key"],
          },
        },
      },
      required: ["results"],
    };

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    let parsed = null;
    let modelUsed = "";
    let lastError = null;

    for (const modelName of GEMINI_MODELS) {
      try {
        console.log(`[Geocode AI] 일괄 좌표 조회 (${modelName}, ${sanitizedPlaces.length}곳, city=${targetCity || "미지정"})`);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema,
            temperature: 0.1,
          },
        });
        const candidateJson = extractJsonFromText(response.text);
        if (!candidateJson || !Array.isArray(candidateJson.results)) {
          throw new Error("좌표 조회 응답 JSON에 results 배열이 없습니다.");
        }
        parsed = candidateJson;
        modelUsed = modelName;
        const isFallback = modelName !== GEMINI_MODELS[0];
        console.log(
          `[Geocode AI] 응답 완료 - 사용 모델: ${modelName}${isFallback ? ` (폴백: ${GEMINI_MODELS[0]} -> ${modelName})` : ""}, thinkingLevel: default`
        );
        break;
      } catch (err) {
        console.warn(`[Geocode AI] 모델 ${modelName} 실패:`, err.message);
        lastError = err;
      }
    }

    if (!parsed) {
      throw lastError || new Error("장소 좌표 일괄 조회에 실패했습니다.");
    }

    const parseCoord = (val, limit) => {
      if (val === null || val === undefined || val === "") return null;
      const n = Number(val);
      return Number.isFinite(n) && n !== 0 && Math.abs(n) <= limit ? Number(n.toFixed(6)) : null;
    };

    const results = parsed.results.map((r) => ({
      key: String(r.key || ""),
      lat: parseCoord(r.lat, 90),
      lng: parseCoord(r.lng, 180),
    }));

    return res.json({
      ok: true,
      modelUsed,
      thinkingLevel: "default",
      usedModel: formatUsedModelLabel(modelUsed),
      results,
    });
  } catch (err) {
    console.error("[/api/geocode-places] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "장소 좌표 조회 중 오류가 발생했습니다.",
    });
  }
});

// ==========================================================
// 공용 일정·결제수단 정규화 헬퍼
// ==========================================================
function normalizePaymentType(val) {
  const s = String(val || "").trim().toLowerCase();
  if (s === "cash_only" || s === "cash" || s === "현금필수") return "cash_only";
  if (s === "cash_preferred" || s === "현금권장") return "cash_preferred";
  return "card_ok";
}

function normalizeCashPerPerson(val, paymentType, fallbackMealCost = 0) {
  if (paymentType === "card_ok") return 0;
  const n = Number(val);
  if (Number.isFinite(n) && n > 0) return Math.round(n);
  if (Number.isFinite(fallbackMealCost) && fallbackMealCost > 0) return Math.round(fallbackMealCost);
  return 0;
}

function normalizeScheduleItem(it, idx, parseCoordFn) {
  const parseCoord =
    parseCoordFn ||
    ((val, limit) => {
      const n = Number(val);
      return Number.isFinite(n) && n !== 0 && Math.abs(n) <= limit ? Number(n.toFixed(6)) : null;
    });

  const place = String(it?.place || "").trim();
  if (!place) return null;
  const timeMatch = String(it.time || "").match(/(\d{1,2}:\d{2})/);
  const rawTime = timeMatch ? timeMatch[1].padStart(5, "0") : "";
  const lat = parseCoord(it.lat, 90);
  const lng = parseCoord(it.lng, 180);

  const rawOptions = Array.isArray(it.restaurantOptions) ? it.restaurantOptions : [];
  const itemMemoText = String(it.memo || "").trim();
  const isLodgingIncludedMeal = /숙박\s*플랜\s*포함|조식\s*포함|석식\s*포함/i.test(`${place} ${itemMemoText}`);

  const restaurantOptions = rawOptions
    .slice(0, 3)
    .map((opt, optIdx) => {
      const name = String(opt?.name || "").trim();
      if (!name) return null;
      const rawPriceNote = String(opt?.priceNote || "").trim();
      const optIsLodgingIncluded =
        isLodgingIncludedMeal || /숙박\s*플랜\s*포함/i.test(`${name} ${rawPriceNote}`);
      const rawCost = Number(opt?.estimatedCostPerPersonKRW);
      const estimatedCostPerPersonKRW = optIsLodgingIncluded
        ? 0
        : Number.isFinite(rawCost) && rawCost > 0
          ? Math.max(1000, Math.round(rawCost / 1000) * 1000)
          : null;
      const priceNote = optIsLodgingIncluded
        ? (rawPriceNote || "숙박 플랜 포함 (0원)")
        : rawPriceNote ||
          (estimatedCostPerPersonKRW
            ? `1인 약 ${estimatedCostPerPersonKRW.toLocaleString("ko-KR")}원`
            : "");
      const optPayType = normalizePaymentType(opt?.paymentType);
      const optCash = optIsLodgingIncluded
        ? 0
        : normalizeCashPerPerson(
            opt?.estimatedCashPerPersonKRW,
            optPayType,
            estimatedCostPerPersonKRW || 0
          );
      return {
        rank: Number(opt.rank) || optIdx + 1,
        name,
        ratingLabel: String(opt.ratingLabel || "현지 인기 맛집").trim(),
        signatureMenu: String(opt.signatureMenu || "").trim(),
        verifiedHours: String(opt.verifiedHours || "").trim(),
        waitingInfo: String(opt.waitingInfo || "").trim(),
        estimatedCostPerPersonKRW,
        priceNote,
        paymentType: optPayType,
        estimatedCashPerPersonKRW: optCash,
        lat: parseCoord(opt.lat, 90),
        lng: parseCoord(opt.lng, 180),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank);

  const rawAdmDigits = String(it?.estimatedAdmissionPerPersonKRW ?? "").replace(/[^0-9]/g, "");
  const parsedAdmission = parseInt(rawAdmDigits, 10) || 0;
  const admissionFacilityName = String(it?.admissionFacilityName || "").trim();
  const admissionNote = String(it?.admissionNote || "").trim();
  const isFreeAdmissionNote =
    /(?:무료\s*입장|입장\s*무료|무료\s*관람|무료\s*개방)/.test(admissionNote) &&
    !/전망대|유료|엔|원/.test(admissionNote.replace(/무료\s*입장|입장\s*무료/g, ""));
  const estimatedAdmissionPerPersonKRW =
    !isFreeAdmissionNote && parsedAdmission > 0
      ? Math.max(1000, Math.round(parsedAdmission / 1000) * 1000)
      : 0;

  const firstRestCost = restaurantOptions[0]?.estimatedCostPerPersonKRW || 0;
  const itemPaymentType = normalizePaymentType(it.paymentType || restaurantOptions[0]?.paymentType);
  let itemCashCost = isLodgingIncludedMeal
    ? 0
    : normalizeCashPerPerson(
        it.estimatedCashPerPersonKRW,
        itemPaymentType,
        firstRestCost || estimatedAdmissionPerPersonKRW
      );
  if (
    itemPaymentType !== "card_ok" &&
    restaurantOptions.length === 0 &&
    estimatedAdmissionPerPersonKRW > 0 &&
    itemCashCost < estimatedAdmissionPerPersonKRW
  ) {
    itemCashCost = estimatedAdmissionPerPersonKRW;
  }

  const visitRaw = String(it.visitStatus || "").trim();
  const visitStatus =
    visitRaw === "사전 예약 필요" || visitRaw === "방문 전 확인 필요" ? visitRaw : "방문 가능";

  return {
    time: rawTime,
    place,
    areaCity: String(it.areaCity || "").trim(),
    memo: itemMemoText,
    hoursInfo: String(it.hoursInfo || "").trim(),
    visitStatus,
    paymentType: itemPaymentType,
    estimatedCashPerPersonKRW: itemCashCost,
    estimatedAdmissionPerPersonKRW,
    admissionFacilityName,
    admissionNote,
    transitFromPrev: idx === 0 ? "" : String(it.transitFromPrev || "").trim(),
    lat,
    lng,
    restaurantOptions,
  };
}

// ==========================================================
// 환율 조회 API (GET /api/exchange-rate)
// ==========================================================
const DEFAULT_EXCHANGE_RATES = {
  JPY: 900, // 100 JPY -> KRW
  USD: 1430, // 1 USD -> KRW
  EUR: 1520, // 1 EUR -> KRW
  TWD: 44, // 1 TWD -> KRW
  VND: 5.6, // 100 VND -> KRW
  THB: 41, // 1 THB -> KRW
};

app.get("/api/exchange-rate", async (req, res) => {
  try {
    const response = await fetch("https://open.er-api.com/v6/latest/KRW", {
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const r = data?.rates || {};
    const calcUnit = (code, multiplier = 1, decimals = 1) => {
      const v = Number(r[code]);
      if (!Number.isFinite(v) || v <= 0) return DEFAULT_EXCHANGE_RATES[code];
      const krwVal = (1 / v) * multiplier;
      const factor = Math.pow(10, decimals);
      return Math.round(krwVal * factor) / factor;
    };

    const rates = {
      JPY: calcUnit("JPY", 100, 1),
      USD: calcUnit("USD", 1, 0),
      EUR: calcUnit("EUR", 1, 0),
      TWD: calcUnit("TWD", 1, 1),
      VND: calcUnit("VND", 100, 2),
      THB: calcUnit("THB", 1, 1),
    };

    return res.json({
      ok: true,
      source: "live",
      updatedAt: data.time_last_update_utc || new Date().toISOString(),
      rates,
    });
  } catch (err) {
    console.warn("[/api/exchange-rate] Fallback rates used:", err.message);
    return res.json({
      ok: true,
      source: "fallback",
      updatedAt: new Date().toISOString(),
      rates: { ...DEFAULT_EXCHANGE_RATES },
    });
  }
});

// ==========================================================
// 하이브리드 날씨 조회 & 옷차림 브리핑 (POST /api/weather-forecast)
// ==========================================================
function decodeWmoWeather(code, precipProb = 0) {
  const c = Number(code);
  let icon = "⛅";
  let label = "구름 조금";
  let isWet = false;

  if (c === 0) {
    icon = "☀️";
    label = "맑음";
  } else if (c === 1 || c === 2) {
    icon = "⛅";
    label = "구름 조금";
  } else if (c === 3) {
    icon = "☁️";
    label = "흐림";
  } else if (c === 45 || c === 48) {
    icon = "🌫️";
    label = "안개";
  } else if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) {
    icon = "🌧️";
    label = "비";
    isWet = true;
  } else if ([71, 73, 75, 77, 85, 86].includes(c)) {
    icon = "❄️";
    label = "눈";
    isWet = true;
  } else if ([95, 96, 99].includes(c)) {
    icon = "⛈️";
    label = "뇌우";
    isWet = true;
  }

  if (Number(precipProb) >= 40) {
    isWet = true;
  }
  return { icon, label, isRainOrSnow: isWet };
}

function enumerateDateRange(startStr, endStr, maxDays = 14) {
  const toUtcDate = (str) => {
    const [y, m, d] = String(str || "").split("-").map(Number);
    return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  };
  const s = toUtcDate(startStr);
  const e = toUtcDate(endStr);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return [];
  const dates = [];
  let cur = new Date(s.getTime());
  while (cur <= e && dates.length < maxDays) {
    dates.push(cur.toISOString().slice(0, 10));
    cur = new Date(cur.getTime() + 86400000);
  }
  return dates;
}

function shiftDateYearMinusOne(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const prevY = y - 1;
  if (m === 2 && d === 29) return `${prevY}-02-28`;
  return `${String(prevY).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

async function resolveCityCoordinates(city, travelMode, geminiApiKey) {
  const cleanCity = String(city || "").trim();
  if (!cleanCity) return null;

  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanCity)}&count=1&language=ko&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (geoRes.ok) {
      const geoData = await geoRes.json();
      if (Array.isArray(geoData?.results) && geoData.results.length > 0) {
        const hit = geoData.results[0];
        return {
          lat: Number(hit.latitude),
          lng: Number(hit.longitude),
          name: hit.name || cleanCity,
        };
      }
    }
  } catch {
    // fallback to Gemini geocoding
  }

  if (!geminiApiKey) return null;
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  for (const modelName of GEMINI_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: `다음 ${travelMode === "domestic" ? "대한민국 국내" : "해외"} 여행 도시("${cleanCity}")의 대표 위도(lat), 경도(lng), 표준 도시명(name)을 JSON으로만 답하세요: { "lat": 37.7519, "lng": 128.8761, "name": "강릉" }`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              lat: { type: Type.NUMBER },
              lng: { type: Type.NUMBER },
              name: { type: Type.STRING },
            },
            required: ["lat", "lng", "name"],
          },
          temperature: 0.1,
        },
      });
      const parsed = extractJsonFromText(response.text);
      if (parsed && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lng))) {
        const isFallback = modelName !== GEMINI_MODELS[0];
        console.log(
          `[Weather Geocode AI] 응답 완료 - 사용 모델: ${modelName}${isFallback ? ` (폴백: ${GEMINI_MODELS[0]} -> ${modelName})` : ""}, thinkingLevel: default`
        );
        return {
          lat: Number(parsed.lat),
          lng: Number(parsed.lng),
          name: String(parsed.name || cleanCity),
        };
      }
    } catch {
      // try next model
    }
  }
  return null;
}

app.post("/api/weather-forecast", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    const { city = "", startDate = "", endDate = "", travelMode = "overseas" } = req.body || {};

    if (!String(city || "").trim() || !startDate || !endDate) {
      return res.status(400).json({ ok: false, error: "도시명, 출발일, 도착일이 모두 필요합니다." });
    }

    const dates = enumerateDateRange(startDate, endDate, 14);
    if (dates.length === 0) {
      return res.status(400).json({ ok: false, error: "올바른 여행 날짜 범위를 입력해 주세요." });
    }

    const coords = await resolveCityCoordinates(city, travelMode, geminiApiKey);
    if (!coords) {
      return res.status(404).json({ ok: false, error: `'${city}' 지역의 날씨 좌표를 찾지 못했습니다.` });
    }

    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayDiff = (iso) => {
      const [y, m, d] = iso.split("-").map(Number);
      const t = new Date(Date.UTC(y, m - 1, d));
      return Math.round((t.getTime() - todayUtc.getTime()) / 86400000);
    };

    const liveDates = dates.filter((d) => {
      const diff = dayDiff(d);
      return diff >= 0 && diff <= 15;
    });
    const historicalDates = dates.filter((d) => !liveDates.includes(d));

    const weatherByDate = new Map();

    if (liveDates.length > 0) {
      const liveStart = liveDates[0];
      const liveEnd = liveDates[liveDates.length - 1];
      const liveUrl = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode&timezone=auto&start_date=${liveStart}&end_date=${liveEnd}`;
      const liveRes = await fetch(liveUrl, { signal: AbortSignal.timeout(7000) });
      if (liveRes.ok) {
        const liveData = await liveRes.json();
        const times = liveData?.daily?.time || [];
        times.forEach((dt, idx) => {
          const tempMax = Math.round(Number(liveData.daily.temperature_2m_max?.[idx] ?? 0));
          const tempMin = Math.round(Number(liveData.daily.temperature_2m_min?.[idx] ?? 0));
          const precipProb = Math.round(Number(liveData.daily.precipitation_probability_max?.[idx] ?? 0));
          const wcode = Number(liveData.daily.weathercode?.[idx] ?? 1);
          const decoded = decodeWmoWeather(wcode, precipProb);
          weatherByDate.set(dt, {
            date: dt,
            tempMin,
            tempMax,
            precipProb,
            weatherCode: wcode,
            ...decoded,
            sourceType: "live_forecast",
          });
        });
      }
    }

    if (historicalDates.length > 0) {
      const histPairs = historicalDates.map((orig) => ({ orig, prev: shiftDateYearMinusOne(orig) }));
      const histStart = histPairs[0].prev;
      const histEnd = histPairs[histPairs.length - 1].prev;
      const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.lat}&longitude=${coords.lng}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weathercode&timezone=auto&start_date=${histStart}&end_date=${histEnd}`;
      const histRes = await fetch(archiveUrl, { signal: AbortSignal.timeout(7000) });
      if (histRes.ok) {
        const histData = await histRes.json();
        const times = histData?.daily?.time || [];
        const byPrev = new Map();
        times.forEach((dt, idx) => {
          const tempMax = Math.round(Number(histData.daily.temperature_2m_max?.[idx] ?? 0));
          const tempMin = Math.round(Number(histData.daily.temperature_2m_min?.[idx] ?? 0));
          const precipSum = Number(histData.daily.precipitation_sum?.[idx] ?? 0);
          const wcode = Number(histData.daily.weathercode?.[idx] ?? 1);
          let estProb = 10;
          if ([71, 73, 75, 77, 85, 86, 95, 96, 99, 63, 65, 81, 82].includes(wcode) || precipSum >= 5) {
            estProb = 70;
          } else if ([51, 53, 55, 61, 80].includes(wcode) || precipSum >= 1) {
            estProb = 50;
          } else if (precipSum > 0) {
            estProb = 30;
          }
          const decoded = decodeWmoWeather(wcode, estProb);
          byPrev.set(dt, {
            tempMin,
            tempMax,
            precipProb: estProb,
            weatherCode: wcode,
            ...decoded,
            sourceType: "seasonal_historical",
          });
        });
        histPairs.forEach(({ orig, prev }) => {
          const row = byPrev.get(prev);
          if (row) {
            weatherByDate.set(orig, { date: orig, ...row });
          }
        });
      }
    }

    const daily = dates.map((dt, idx) => {
      const found = weatherByDate.get(dt);
      if (found) return { day: idx + 1, ...found };
      return {
        day: idx + 1,
        date: dt,
        tempMin: 10,
        tempMax: 18,
        precipProb: 20,
        weatherCode: 1,
        icon: "⛅",
        label: "정보 부족",
        isRainOrSnow: false,
        sourceType: "seasonal_historical",
      };
    });

    const forecastType = liveDates.length > 0 && historicalDates.length === 0 ? "live_forecast" : "seasonal_historical";
    const tempMinOverall = Math.min(...daily.map((d) => d.tempMin));
    const tempMaxOverall = Math.max(...daily.map((d) => d.tempMax));

    let overallSummary = `${coords.name} 기간 평균 최저 ${tempMinOverall}°C ~ 최고 ${tempMaxOverall}°C 예상`;
    let outfitGuide = "일교차에 대비해 얇은 겉옷과 편한 신발을 준비하세요.";
    let weatherPackingList = ["접이식 우산", "얇은 겉옷"];
    const tipByDate = new Map();
    let weatherModelUsed = "";

    if (geminiApiKey) {
      const ai = new GoogleGenAI({ apiKey: geminiApiKey });
      const weatherContext = daily
        .map((d) => `- Day ${d.day} (${d.date}): ${d.label}, 최저 ${d.tempMin}°C / 최고 ${d.tempMax}°C, 강수확률 ${d.precipProb}%`)
        .join("\n");

      const prompt = `당신은 여행 기상·옷차림 스타일리스트입니다.
아래 ${coords.name}(${travelMode === "domestic" ? "국내" : "해외"})의 ${startDate}~${endDate} 기상 데이터를 바탕으로 실용적인 한국어 요약과 옷차림·준비물 가이드를 JSON으로 작성하세요.

[기상 데이터 (${forecastType === "live_forecast" ? "실시간 기상 예보" : "전년도 동기간 기상 관측 기반"})]
${weatherContext}

반환 JSON:
{
  "overallSummary": "2문장 이내의 전체 날씨 특징 요약",
  "outfitGuide": "구체적인 추천 옷차림 2문장 (아우터·이너·신발 팁 포함)",
  "weatherPackingList": ["접이식 우산", "경량 패딩"],
  "dayTips": [
    { "date": "${daily[0].date}", "tip": "12자 이내 짧은 팁" }
  ]
}`;

      for (const modelName of GEMINI_MODELS) {
        try {
          const resp = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  overallSummary: { type: Type.STRING },
                  outfitGuide: { type: Type.STRING },
                  weatherPackingList: { type: Type.ARRAY, items: { type: Type.STRING } },
                  dayTips: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        date: { type: Type.STRING },
                        tip: { type: Type.STRING },
                      },
                      required: ["date", "tip"],
                    },
                  },
                },
                required: ["overallSummary", "outfitGuide", "weatherPackingList", "dayTips"],
              },
              temperature: 0.3,
            },
          });
          const gJson = extractJsonFromText(resp.text);
          if (gJson) {
            weatherModelUsed = modelName;
            const isFallback = modelName !== GEMINI_MODELS[0];
            console.log(
              `[Weather AI] 응답 완료 - 사용 모델: ${modelName}${isFallback ? ` (폴백: ${GEMINI_MODELS[0]} -> ${modelName})` : ""}, thinkingLevel: default`
            );
            if (gJson.overallSummary) overallSummary = String(gJson.overallSummary).trim();
            if (gJson.outfitGuide) outfitGuide = String(gJson.outfitGuide).trim();
            if (Array.isArray(gJson.weatherPackingList)) {
              weatherPackingList = gJson.weatherPackingList.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 8);
            }
            if (Array.isArray(gJson.dayTips)) {
              gJson.dayTips.forEach((t) => {
                if (t?.date && t?.tip) tipByDate.set(String(t.date), String(t.tip).trim());
              });
            }
            break;
          }
        } catch (err) {
          console.warn(`[Weather AI] ${modelName} 요약 실패:`, err.message);
        }
      }
    }

    const enrichedDaily = daily.map((d) => ({
      ...d,
      tip: tipByDate.get(d.date) || `${d.label} · 일교차 주의`,
    }));

    return res.json({
      ok: true,
      modelUsed: weatherModelUsed || "",
      thinkingLevel: weatherModelUsed ? "default" : "",
      usedModel: formatUsedModelLabel(weatherModelUsed || ""),
      city: coords.name,
      forecastType,
      tempMinOverall,
      tempMaxOverall,
      overallSummary,
      outfitGuide,
      weatherPackingList,
      daily: enrichedDaily,
    });
  } catch (err) {
    console.error("[/api/weather-forecast] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "날씨 브리핑 조회 중 오류가 발생했습니다.",
    });
  }
});

// ==========================================================
// 우천·플랜 B 실내 대체 코스 생성 (POST /api/rainy-plan-b)
// ==========================================================
app.post("/api/rainy-plan-b", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({ ok: false, error: "서버 .env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다." });
    }

    const {
      travelMode = "overseas",
      destination = "",
      day = 1,
      date = "",
      weekday = "",
      weatherSummary = "",
      confirmedHotel = "",
      items = [],
    } = req.body || {};

    if (!String(destination || "").trim() || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: "여행지와 기존 일차 일정이 필요합니다." });
    }

    const isDomestic = travelMode === "domestic";
    const originalLines = items
      .map((it, idx) => {
        const hasRest = Array.isArray(it.restaurantOptions) && it.restaurantOptions.length > 0;
        return `${idx + 1}. [${it.time || "시간미정"}] ${it.place}${hasRest ? " (식사 일정 - 식당 유지 권장)" : ""} | 메모: ${it.memo || "없음"}`;
      })
      .join("\n");

    const prompt = `당신은 비·눈 등 기상 악화 대비 실내 동선 재설계 전문 여행 플래너입니다.
아래 ${isDomestic ? "대한민국 국내" : "해외"} 여행지(${destination})의 Day ${day} (${date} ${weekday}) 일정을 비/눈 오는 날에도 쾌적하게 즐길 수 있는 **우천 플랜 B 실내 대체 코스**로 수정해 주세요.

[현재 조건]
- 여행지: ${destination}
- 날짜: Day ${day} (${date} ${weekday})
- 기상 상황: ${weatherSummary || "비 또는 눈 예보"}
- 확정 숙소: ${confirmedHotel || "별도 고정 숙소 없음"}
- 기존 일정:
${originalLines}

[플랜 B 재설계 규칙]
1. **고정 항목 유지**: 확정 숙소 체크인/체크아웃/복귀와 점심·저녁 식당 동선은 가능한 한 그대로 유지하세요. (식사 일정의 restaurantOptions 1~3순위도 필요 시 그대로 유지 또는 실내 접근성 좋은 대안으로 제공)
2. **야외 일정 → 실내 대체**: 야외 산책·전망대·해변·야외 공원·야외 시장 등 비 맞기 쉬운 일정만 인근의 **실내 박물관·미술관·아쿠아리움·복합쇼핑몰·실내 온천·전망 좋은 로컬 카페** 등으로 대체하세요.
3. **실시간 영업 검증**: 해당 요일(${weekday}) 정기휴무가 아닌 실제 영업 중인 실내 장소만 고르세요.
4. **필수 필드**: 각 항목에 time, place, areaCity(실제 소재 도시명), memo(변경 사유 및 실내 팁 포함), hoursInfo, visitStatus, paymentType(cash_only|cash_preferred|card_ok), estimatedCashPerPersonKRW, estimatedAdmissionPerPersonKRW(성인 1인 입장료 원화 정수, 무료·식사는 0), admissionFacilityName(복합 무료 공원+유료 시설일 때 유료 시설명만, 그 외 ""), admissionNote("1인 약 15,000원" / "무료 입장" / 식사는 ""), transitFromPrev(1.2km 초과 시 도보 약 5~10분 축소 금지, 실제 도보 시간 또는 대중교통·자차 안내), lat, lng, restaurantOptions를 모두 포함하세요. (현금 전용/권장 실내 유료 시설이면 estimatedCashPerPersonKRW에 입장료 금액을 반드시 포함하세요.)

JSON 형식으로만 반환:
{
  "planBReason": "야외 코스를 어떤 실내 권역/시설 중심으로 대체했는지 2문장 요약",
  "items": [ ... ]
}`;

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
      models: ITINERARY_MODELS,
      contents: prompt,
      useSearchTool: true,
      temperature: 0.3,
      timeoutMs: 90000,
      logTag: "Rainy PlanB AI",
      validate: (json) => Boolean(json && Array.isArray(json.items) && json.items.length > 0),
    });

    const normalizedItems = parsed.items
      .map((it, idx) => normalizeScheduleItem(it, idx))
      .filter(Boolean);

    return res.json({
      ok: true,
      modelUsed,
      thinkingLevel,
      usedModel,
      planBReason: String(parsed.planBReason || "우천 시 쾌적하게 이동 가능한 실내 명소 중심으로 재구성했습니다.").trim(),
      items: normalizedItems,
    });
  } catch (err) {
    console.error("[/api/rainy-plan-b] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "우천 플랜 B 생성 중 오류가 발생했습니다.",
    });
  }
});

// ==========================================================
// AI 맞춤 렌트카 추천 (POST /api/recommend-rental-cars)
// ==========================================================
app.post("/api/recommend-rental-cars", async (req, res) => {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return res.status(500).json({ ok: false, error: "서버 .env 파일에 GEMINI_API_KEY가 설정되어 있지 않습니다." });
    }

    const {
      travelMode = "overseas",
      city = "",
      pickupPoint = "",
      startDate = "",
      endDate = "",
      nights = 1,
      adults = 1,
      carClassPref = "전체 추천",
      winterGear = false,
      itineraryPlaces = "",
    } = req.body || {};

    if (!String(city || pickupPoint || "").trim()) {
      return res.status(400).json({ ok: false, error: "여행지 또는 픽업 지점을 입력해 주세요." });
    }

    const isDomestic = travelMode === "domestic";
    const safeAdults = Math.max(1, Math.min(8, Math.round(Number(adults) || 1)));
    const safeNights = Math.max(1, Math.round(Number(nights) || 1));
    const rentalDays = Math.max(1, safeNights + 1);
    const targetArea = String(city || pickupPoint).trim();
    const itinerarySummary = String(itineraryPlaces || "").trim();

    const luggageRuleText =
      safeAdults >= 3
        ? `\n- **[수하물 적재 필수 조건 — 성인 ${safeAdults}명]**: 성인 3~4명 이상과 대형 캐리어(${safeAdults}개) 적재를 고려해 **소형·준중형 SUV(토요타 코롤라 크로스, 야리스 크로스, 혼다 베젤 등)** 및 **3열 접이식 소형 미니밴(토요타 시엔타(Sienta), 혼다 프리드 등), 경차·소형 해치백**은 적재 불가하므로 **추천에서 완전히 제외**하세요. 반드시 수하물 적재가 가능한 **중형급 이상 SUV(토요타 RAV4, 해리어(Harrier), 마쓰다 CX-5, 쏘렌토/싼타페급)** 또는 **정식 미니밴(토요타 노아(Noah)·복시(Voxy)·닛산 세레나(Serena), 카니발급)**만 추천하세요.`
        : "";

    const prompt = `당신은 ${isDomestic ? "대한민국 국내" : "해외"} 렌트카 전문 컨시어지입니다.
Google 검색으로 최신 현지 렌트카 시세와 도로 사정, 유가 정보를 참고해 아래 조건에 맞는 3가지 등급별 맞춤 렌트카 추천안을 JSON으로 작성해 주세요.

[렌트 조건]
- 여행 구분: ${isDomestic ? "국내여행" : "해외여행"}
- 여행지: ${targetArea}
- 픽업/반납 지점: ${pickupPoint || targetArea}
- 대여 기간: ${startDate || "미정"} ~ ${endDate || "미정"} (약 ${rentalDays}일 기준)
- 탑승 인원: 성인 ${safeAdults}명 (수하물 캐리어 ${safeAdults}개 적재 고려)${luggageRuleText}
- 희망 차급: ${carClassPref || "전체 추천"}
- 겨울/산간 옵션 (스노우타이어·4WD): ${winterGear ? "필수 포함 (눈길/결빙 대비 4WD·스노우타이어 비용 반영)" : "일반 타이어 기준"}
- 일정 주요 방문지: ${itinerarySummary || "등록된 세부 일정 없음 (해당 지역 주요 관광지·근교 왕복 기준 추정)"}

[추천 규칙]
1. 반드시 **3가지 티어**를 반환하세요:
   - 1) \`실속 추천\` (${safeAdults >= 3 ? "캐리어 적재가 가능한 준중형 왜건/중형 세단 또는 중형 SUV 엔트리급" : "경제적인 경차·소형 또는 가성비 모델"})
   - 2) \`밸런스 표준 추천\` (${safeAdults >= 3 ? "중형 SUV(RAV4, 스포티지/투싼급 이상)" : "주행 안정성·트렁크 공간·가성비가 균형 잡힌 대표 모델"})
   - 3) \`여유 공간·패밀리 추천\` (${safeAdults >= 3 ? "정식 미니밴(노아·복시·세레나·카니발급) 또는 대형 SUV" : "넓은 트렁크·SUV·미니밴/하이브리드 등 쾌적한 모델"})
2. \`estimatedTotalKRW\`는 **${rentalDays}일 대여 + 완전자차(슈퍼면책/NOC 포함)${winterGear ? " + 스노우타이어/4WD 옵션" : ""} 기준 현실적인 원화 환산 총액 정수**(천 원 단위 반올림)로 계산하세요.
3. **예상 유류비(기름값) 산출 규칙 (필수)**:
   - \`estimatedFuelKRW\`: 여행 일수(${rentalDays}일), ${itinerarySummary ? "위 일정 방문지 간 예상 주행거리(km)" : `${targetArea} 주요 관광 권역 예상 주행거리(km)`}, 해당 추천 차종(\`carModelExample\`)의 실연비(하이브리드/경차/SUV/미니밴${winterGear ? " 및 겨울철 4WD 연비 감안" : ""}), 해당 국가·지역 최신 평균 유가(원화 환산)를 반영한 **예상 총 기름값(원화 환산 정수, 천 원 단위 반올림)**
   - \`fuelCalcNote\`: 산출 근거를 요약한 짧은 한글 문구 (예: "예상 주행 약 420km · 연비 18km/L · 현지 휘발유가 기준")
   - \`fuelType\`: 사용 유종 라벨 (예: "하이브리드(휘발유)", "휘발유(레귤러)", "경유")
4. \`drivingTips\`에는 현지 통행료 패스(ETC/하이패스), 주차 주의사항, 면허증 또는 좌측/우측 통행 등 실용 팁 1~2문장을 적으세요.
5. **예약·조회 URL 반환 규칙 (중요)**:
   - \`platformLinks\`: 3~4개의 \`{ name, url }\` 배열을 반환하세요. (${isDomestic ? "국내: 카모아(제주 외 지역은 KTX·역사 연계 카모아), 제주 지역이면 제주패스 렌트카, 롯데렌터카, SK렌터카" : "해외: 클룩(Klook) 렌트카, 렌탈카스닷컴, 일본이면 토요타 렌터카, 일본 외 국가면 Sixt 또는 Hertz"})
   - 각 추천 차종마다 \`directSearchUrl\`(해당 픽업 지점·차종·겨울옵션 조회 가능한 실제 검증된 https:// 예약·검색 URL, 존재하지 않는 임의 경로/세션 ID 추측 금지)과 \`compareSearchLabel\`(예: "이 차종 실시간 요금 조회 ↗")을 포함하세요.

JSON 형식으로만 응답:
{
  "summary": "전체 렌트 추천 요약 1~2문장",
  "platformLinks": [
    { "name": "클룩(Klook) 렌트카 ↗", "url": "https://www.klook.com/ko/car-rentals/" }
  ],
  "recommendations": [
    {
      "tierLabel": "실속 추천",
      "carModelExample": "모닝 / 캐스퍼 (경형)",
      "capacityInfo": "성인 2~3명 · 기내용 캐리어 2개",
      "recommendReason": "추천 이유 1~2줄",
      "estimatedTotalKRW": 165000,
      "dailyPriceNote": "1일 약 55,000원 (완전자차 포함)",
      "estimatedFuelKRW": 48000,
      "fuelCalcNote": "예상 주행 약 420km · 연비 18km/L · 현지 휘발유가 기준",
      "fuelType": "하이브리드(휘발유)",
      "drivingTips": "현지 운전 및 주차 핵심 팁",
      "directSearchUrl": "https://www.klook.com/ko/car-rentals/",
      "compareSearchLabel": "이 차종 실시간 요금 조회 ↗"
    }
  ]
}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        platformLinks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              url: { type: Type.STRING },
            },
            required: ["name", "url"],
          },
        },
        recommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              tierLabel: { type: Type.STRING },
              carModelExample: { type: Type.STRING },
              capacityInfo: { type: Type.STRING },
              recommendReason: { type: Type.STRING },
              estimatedTotalKRW: { type: Type.INTEGER },
              dailyPriceNote: { type: Type.STRING },
              estimatedFuelKRW: { type: Type.INTEGER },
              fuelCalcNote: { type: Type.STRING },
              fuelType: { type: Type.STRING },
              drivingTips: { type: Type.STRING },
              directSearchUrl: { type: Type.STRING },
              compareSearchLabel: { type: Type.STRING },
            },
            required: [
              "tierLabel",
              "carModelExample",
              "capacityInfo",
              "recommendReason",
              "estimatedTotalKRW",
              "dailyPriceNote",
              "estimatedFuelKRW",
              "fuelCalcNote",
              "fuelType",
              "drivingTips",
              "directSearchUrl",
              "compareSearchLabel",
            ],
          },
        },
      },
      required: ["summary", "platformLinks", "recommendations"],
    };

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const { parsed, modelUsed, thinkingLevel, usedModel } = await generateJsonWithGeminiModels(ai, {
      models: ITINERARY_MODELS,
      contents: prompt,
      useSearchTool: true,
      responseSchema,
      temperature: 0.3,
      timeoutMs: 90000,
      logTag: "Rental AI",
      validate: (json) => Boolean(json && Array.isArray(json.recommendations) && json.recommendations.length > 0),
    });

    const sanitizeRentalUrl = (rawUrl, fallbackUrl) => {
      const str = String(rawUrl || "").trim();
      if (
        /^https:\/\/[^\s<>{}]+$/i.test(str) &&
        !str.includes("vertexaisearch.cloud.google.com") &&
        !str.includes("undefined")
      ) {
        return str;
      }
      return fallbackUrl;
    };

    const areaText = String(pickupPoint || targetArea || "").trim();
    const regionCheckText = `${areaText} ${targetArea}`;
    const isJeju = /제주|cju/i.test(regionCheckText);
    const isJapan = /일본|도쿄|오사카|교토|후쿠오카|삿포로|홋카이도|신치토세|간사이|나리타|하네다|오키나와|나하|나고야|기타큐슈|유후인|오타루|하코다테|아사히카와|다카마쓰|마쓰야마|nrt|hnd|kix|fuk|cts|oka|kkj|ngo/i.test(
      regionCheckText
    );
    const winterQuery = winterGear ? " 4WD 스노우타이어" : "";
    const dateQuery = startDate && endDate ? ` ${startDate} ${endDate}` : "";

    const fallbackPlatformLinks = isDomestic
      ? [
          ...(isJeju
            ? [{ name: "제주패스 렌트카 ↗", url: `https://www.jejupass.com/rentcar` }]
            : [{ name: "KTX·역사 연계 카모아 ↗", url: `https://www.carmore.kr/` }]),
          { name: "카모아 비교 ↗", url: `https://www.carmore.kr/` },
          { name: "롯데렌터카 ↗", url: `https://www.lotterentacar.net/` },
          { name: "SK렌터카 ↗", url: `https://www.skcarrental.com/` },
        ]
      : [
          {
            name: "클룩(Klook) 렌트카 ↗",
            url: `https://www.klook.com/ko/search/result/?query=${encodeURIComponent(`${areaText} 렌트카${winterQuery}`)}`,
          },
          { name: "렌탈카스닷컴 ↗", url: `https://www.rentalcars.com/ko/` },
          ...(isJapan
            ? [{ name: "토요타 렌터카 ↗", url: `https://rent.toyota.co.jp/global_ko/` }]
            : [
                { name: "Sixt 렌트카 ↗", url: `https://www.sixt.com/` },
                { name: "Hertz 렌트카 ↗", url: `https://www.hertz.com/` },
              ]),
        ];

    const rawPlatformLinks = Array.isArray(parsed.platformLinks) ? parsed.platformLinks : [];
    const platformLinks = fallbackPlatformLinks.map((fb, idx) => {
      const matched = rawPlatformLinks[idx];
      if (!matched || !matched.name) return fb;
      return {
        name: String(matched.name).trim(),
        url: sanitizeRentalUrl(matched.url, fb.url),
      };
    });

    const recommendations = parsed.recommendations.slice(0, 3).map((r, i) => {
      const rawTotal = Number(r.estimatedTotalKRW);
      const estimatedTotalKRW =
        Number.isFinite(rawTotal) && rawTotal > 0
          ? Math.max(10000, Math.round(rawTotal / 1000) * 1000)
          : 150000;
      const rawModelText = String(r.carModelExample || "준중형 세단").replace(/^예\s*:\s*/i, "").trim();
      const carModelExample = rawModelText || "준중형 세단";
      const safeFallbackSearch = isDomestic
        ? `https://search.naver.com/search.naver?query=${encodeURIComponent(`${areaText} ${carModelExample}${winterQuery} 렌트카 예약${dateQuery}`)}`
        : `https://www.klook.com/ko/search/result/?query=${encodeURIComponent(`${areaText} ${carModelExample} 렌트카`)}`;
      const rawFuelNum = parseInt(String(r.estimatedFuelKRW ?? "").replace(/[^0-9]/g, ""), 10) || 0;
      const estimatedFuelKRW =
        rawFuelNum > 0 ? Math.max(1000, Math.round(rawFuelNum / 1000) * 1000) : 0;
      const fuelType = String(r.fuelType || "휘발유(레귤러)").trim();
      const fuelCalcNote = String(
        r.fuelCalcNote || `약 ${rentalDays}일 예상 주행 · 현지 유가 기준`
      ).trim();
      return {
        tierLabel: String(r.tierLabel || ["실속 추천", "밸런스 표준 추천", "여유 공간·패밀리 추천"][i] || "추천").trim(),
        carModelExample,
        capacityInfo: String(r.capacityInfo || `성인 ${safeAdults}명 탑승 가능`).trim(),
        recommendReason: String(r.recommendReason || "").trim(),
        estimatedTotalKRW,
        dailyPriceNote: String(r.dailyPriceNote || `약 ${rentalDays}일 완전자차 포함 기준`).trim(),
        estimatedFuelKRW,
        fuelCalcNote,
        fuelType,
        drivingTips: String(r.drivingTips || "").trim(),
        directSearchUrl: sanitizeRentalUrl(r.directSearchUrl, safeFallbackSearch),
        compareSearchLabel: String(r.compareSearchLabel || "이 차종 실시간 요금 조회 ↗").trim(),
      };
    });

    return res.json({
      ok: true,
      modelUsed,
      thinkingLevel,
      usedModel,
      rentalDays,
      summary: String(parsed.summary || `${targetArea} 일정과 탑승 인원(${safeAdults}명)에 맞춘 등급별 렌트카 추천입니다.`).trim(),
      platformLinks,
      recommendations,
    });
  } catch (err) {
    console.error("[/api/recommend-rental-cars] Error:", err);
    return res.status(500).json({
      ok: false,
      error: err.message || "AI 렌트카 추천 중 오류가 발생했습니다.",
    });
  }
});

function sanitizeRoomId(rawRoomId) {
  const trimmed = String(rawRoomId ?? "").trim();
  if (!trimmed) return "default";
  return trimmed.slice(0, 50);
}

function hashRoomPassword(rawPassword) {
  const str = String(rawPassword ?? "");
  if (!str) return "";
  return crypto.createHash("sha256").update(str).digest("hex");
}

function stripRoomPasswordHash(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { cleanPayload: payload || null, storedHash: "" };
  }
  const { __roomPasswordHash, ...cleanPayload } = payload;
  return {
    cleanPayload,
    storedHash: typeof __roomPasswordHash === "string" ? __roomPasswordHash : "",
  };
}

app.get("/api/cloud-sync", async (req, res) => {
  if (!supabase) {
    const msg = getSupabaseNotConfiguredMessage();
    return res.json({
      ok: false,
      configured: false,
      payload: null,
      updated_at: null,
      error: msg,
      message: msg,
    });
  }
  try {
    const roomId = sanitizeRoomId(req.query?.roomId);
    const roomPwd = String(req.headers["x-room-password"] || "");

    const { data, error } = await supabase
      .from("planner_sync")
      .select("payload, updated_at")
      .eq("id", roomId)
      .maybeSingle();
    if (error) throw error;

    if (!data) {
      return res.json({
        ok: true,
        configured: true,
        roomId,
        payload: null,
        updated_at: null,
        isNewRoom: true,
        hasPassword: false,
      });
    }

    const { cleanPayload, storedHash } = stripRoomPasswordHash(data.payload);
    if (storedHash) {
      const inputHash = hashRoomPassword(roomPwd);
      if (!inputHash || !timingSafeStringEqual(inputHash, storedHash)) {
        return res.status(403).json({
          ok: false,
          configured: true,
          code: "ROOM_AUTH_FAILED",
          hasPassword: true,
          message: "방 비밀번호가 필요하거나 일치하지 않습니다.",
        });
      }
    }

    return res.json({
      ok: true,
      configured: true,
      roomId,
      payload: cleanPayload,
      updated_at: data.updated_at || null,
      isNewRoom: false,
      hasPassword: Boolean(storedHash),
    });
  } catch (err) {
    const detailMsg = formatSupabaseErrorDetail(err, "클라우드 동기화 데이터를 불러오지 못했습니다.");
    console.error("[GET /api/cloud-sync] Error:", detailMsg);
    return res.status(500).json({
      ok: false,
      configured: true,
      error: detailMsg,
      message: detailMsg,
    });
  }
});

app.post("/api/cloud-sync", async (req, res) => {
  if (!supabase) {
    const msg = getSupabaseNotConfiguredMessage();
    return res.json({
      ok: false,
      configured: false,
      updated_at: null,
      error: msg,
      message: msg,
    });
  }
  try {
    const roomId = sanitizeRoomId(req.body?.roomId);
    const payload = req.body?.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      const msg = "동기화할 payload 데이터가 올바르지 않습니다.";
      return res.status(400).json({
        ok: false,
        configured: true,
        error: msg,
        message: msg,
      });
    }

    const roomPwd = String(req.headers["x-room-password"] || "");
    const hasNewPwdHeader = Object.prototype.hasOwnProperty.call(req.headers, "x-new-room-password");
    const newRoomPwd = hasNewPwdHeader ? String(req.headers["x-new-room-password"] || "") : "";

    const { data: existingRow, error: fetchErr } = await supabase
      .from("planner_sync")
      .select("payload")
      .eq("id", roomId)
      .maybeSingle();
    if (fetchErr) throw fetchErr;

    const existingHash =
      existingRow && typeof existingRow.payload?.__roomPasswordHash === "string"
        ? existingRow.payload.__roomPasswordHash
        : "";

    if (existingHash) {
      const inputHash = hashRoomPassword(roomPwd);
      if (!inputHash || !timingSafeStringEqual(inputHash, existingHash)) {
        return res.status(403).json({
          ok: false,
          configured: true,
          code: "ROOM_AUTH_FAILED",
          hasPassword: true,
          message: "방 비밀번호가 필요하거나 일치하지 않습니다.",
        });
      }
    }

    let nextHash = existingHash;
    if (hasNewPwdHeader) {
      nextHash = newRoomPwd ? hashRoomPassword(newRoomPwd) : "";
    } else if (!existingRow && roomPwd) {
      nextHash = hashRoomPassword(roomPwd);
    }

    const { cleanPayload } = stripRoomPasswordHash(payload);
    const payloadToSave = nextHash
      ? { ...cleanPayload, __roomPasswordHash: nextHash }
      : cleanPayload;

    const updatedAt = new Date().toISOString();
    const { data, error } = await supabase
      .from("planner_sync")
      .upsert(
        {
          id: roomId,
          payload: payloadToSave,
          updated_at: updatedAt,
        },
        { onConflict: "id" }
      )
      .select("updated_at")
      .single();
    if (error) throw error;
    return res.json({
      ok: true,
      configured: true,
      roomId,
      updated_at: data?.updated_at || updatedAt,
      hasPassword: Boolean(nextHash),
    });
  } catch (err) {
    const detailMsg = formatSupabaseErrorDetail(err, "클라우드 동기화 저장 중 오류가 발생했습니다.");
    console.error("[POST /api/cloud-sync] Error:", detailMsg);
    return res.status(500).json({
      ok: false,
      configured: true,
      error: detailMsg,
      message: detailMsg,
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`여행 플래너 서버가 http://0.0.0.0:${PORT} 에서 실행 중입니다.`);
});
