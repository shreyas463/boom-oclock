export type Country = {
  code: string;
  name: string;
  flag: string;
  color: string;
};

const RAW: Array<[string, string, string]> = [
  ["US", "United States", "🇺🇸"],
  ["GB", "United Kingdom", "🇬🇧"],
  ["CA", "Canada", "🇨🇦"],
  ["AU", "Australia", "🇦🇺"],
  ["IN", "India", "🇮🇳"],
  ["DE", "Germany", "🇩🇪"],
  ["FR", "France", "🇫🇷"],
  ["BR", "Brazil", "🇧🇷"],
  ["JP", "Japan", "🇯🇵"],
  ["KR", "South Korea", "🇰🇷"],
  ["CN", "China", "🇨🇳"],
  ["MX", "Mexico", "🇲🇽"],
  ["IT", "Italy", "🇮🇹"],
  ["ES", "Spain", "🇪🇸"],
  ["NL", "Netherlands", "🇳🇱"],
  ["SE", "Sweden", "🇸🇪"],
  ["NO", "Norway", "🇳🇴"],
  ["FI", "Finland", "🇫🇮"],
  ["DK", "Denmark", "🇩🇰"],
  ["PL", "Poland", "🇵🇱"],
  ["UA", "Ukraine", "🇺🇦"],
  ["TR", "Turkey", "🇹🇷"],
  ["SA", "Saudi Arabia", "🇸🇦"],
  ["AE", "United Arab Emirates", "🇦🇪"],
  ["ZA", "South Africa", "🇿🇦"],
  ["NG", "Nigeria", "🇳🇬"],
  ["EG", "Egypt", "🇪🇬"],
  ["KE", "Kenya", "🇰🇪"],
  ["AR", "Argentina", "🇦🇷"],
  ["CL", "Chile", "🇨🇱"],
  ["CO", "Colombia", "🇨🇴"],
  ["PE", "Peru", "🇵🇪"],
  ["NZ", "New Zealand", "🇳🇿"],
  ["IE", "Ireland", "🇮🇪"],
  ["PT", "Portugal", "🇵🇹"],
  ["BE", "Belgium", "🇧🇪"],
  ["CH", "Switzerland", "🇨🇭"],
  ["AT", "Austria", "🇦🇹"],
  ["CZ", "Czechia", "🇨🇿"],
  ["RO", "Romania", "🇷🇴"],
  ["HU", "Hungary", "🇭🇺"],
  ["GR", "Greece", "🇬🇷"],
  ["IL", "Israel", "🇮🇱"],
  ["SG", "Singapore", "🇸🇬"],
  ["MY", "Malaysia", "🇲🇾"],
  ["ID", "Indonesia", "🇮🇩"],
  ["PH", "Philippines", "🇵🇭"],
  ["TH", "Thailand", "🇹🇭"],
  ["VN", "Vietnam", "🇻🇳"],
  ["PK", "Pakistan", "🇵🇰"],
  ["BD", "Bangladesh", "🇧🇩"],
  ["TW", "Taiwan", "🇹🇼"],
  ["HK", "Hong Kong", "🇭🇰"],
  ["RU", "Russia", "🇷🇺"],
  ["KZ", "Kazakhstan", "🇰🇿"],
  ["QA", "Qatar", "🇶🇦"],
  ["KW", "Kuwait", "🇰🇼"],
  ["MA", "Morocco", "🇲🇦"],
  ["GH", "Ghana", "🇬🇭"],
  ["ET", "Ethiopia", "🇪🇹"],
  ["TZ", "Tanzania", "🇹🇿"],
  ["UY", "Uruguay", "🇺🇾"],
  ["CR", "Costa Rica", "🇨🇷"],
  ["IS", "Iceland", "🇮🇸"],
  ["LU", "Luxembourg", "🇱🇺"],
  ["SK", "Slovakia", "🇸🇰"],
  ["SI", "Slovenia", "🇸🇮"],
  ["HR", "Croatia", "🇭🇷"],
  ["RS", "Serbia", "🇷🇸"],
  ["BG", "Bulgaria", "🇧🇬"],
  ["LT", "Lithuania", "🇱🇹"],
  ["LV", "Latvia", "🇱🇻"],
  ["EE", "Estonia", "🇪🇪"],
  ["GE", "Georgia", "🇬🇪"],
  ["AM", "Armenia", "🇦🇲"],
  ["JO", "Jordan", "🇯🇴"],
  ["LB", "Lebanon", "🇱🇧"],
  ["IQ", "Iraq", "🇮🇶"],
  ["NP", "Nepal", "🇳🇵"],
  ["LK", "Sri Lanka", "🇱🇰"],
  ["MM", "Myanmar", "🇲🇲"],
  ["KH", "Cambodia", "🇰🇭"],
  ["MN", "Mongolia", "🇲🇳"],
  ["UZ", "Uzbekistan", "🇺🇿"],
  ["PR", "Puerto Rico", "🇵🇷"],
  ["DO", "Dominican Republic", "🇩🇴"],
  ["CU", "Cuba", "🇨🇺"],
  ["JM", "Jamaica", "🇯🇲"],
  ["EC", "Ecuador", "🇪🇨"],
  ["BO", "Bolivia", "🇧🇴"],
  ["PY", "Paraguay", "🇵🇾"],
  ["VE", "Venezuela", "🇻🇪"],
  ["GT", "Guatemala", "🇬🇹"],
  ["PA", "Panama", "🇵🇦"],
  ["TN", "Tunisia", "🇹🇳"],
  ["DZ", "Algeria", "🇩🇿"],
  ["SN", "Senegal", "🇸🇳"],
  ["CI", "Côte d'Ivoire", "🇨🇮"],
  ["CM", "Cameroon", "🇨🇲"],
  ["UG", "Uganda", "🇺🇬"],
  ["AO", "Angola", "🇦🇴"],
  ["ZW", "Zimbabwe", "🇿🇼"],
];

export const TEAM_PALETTE = [
  "#FF4D2E", "#FFB703", "#3DDC97", "#4CC9F0", "#F72585", "#B8F24A",
  "#FF7A18", "#7B61FF", "#00F5D4", "#FF006E", "#FEE440", "#00BBF9",
  "#F15BB5", "#9B5DE5", "#00F5A0", "#FF9F1C", "#2EC4B6", "#E71D36",
  "#A0C4FF", "#FDFFB6", "#CAFFBF", "#FFD6A5", "#BDB2FF", "#FFC6FF",
  "#FF595E", "#8AC926", "#1982C4", "#6A4C93", "#F4A261", "#2A9D8F",
  "#E9C46A", "#E76F51", "#90BE6D", "#577590", "#F94144", "#43AA8B",
];

function colorFor(code: string): string {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 33 + code.charCodeAt(i)) >>> 0;
  return TEAM_PALETTE[h % TEAM_PALETTE.length];
}

export const COUNTRIES: Country[] = RAW.map(([code, name, flag]) => ({
  code,
  name,
  flag,
  color: colorFor(code),
}));

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function countryByCode(code: string): Country | undefined {
  return BY_CODE.get(code.toUpperCase());
}

export function suggestCountry(locale: string | undefined): string {
  if (!locale) return "US";
  const region = locale.split("-")[1]?.toUpperCase();
  if (region && BY_CODE.has(region)) return region;
  const lang = locale.split("-")[0]?.toLowerCase();
  const langMap: Record<string, string> = {
    en: "US", ja: "JP", ko: "KR", de: "DE", fr: "FR", es: "ES", pt: "BR",
    it: "IT", nl: "NL", sv: "SE", pl: "PL", tr: "TR", ar: "SA", hi: "IN",
    zh: "CN", ru: "RU", uk: "UA", vi: "VN", th: "TH", id: "ID",
  };
  return (lang && langMap[lang]) || "US";
}
