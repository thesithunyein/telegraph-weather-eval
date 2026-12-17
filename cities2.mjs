// Batch 2 locations. [name, latitude, longitude, tags]
// Tags: monsoon, desert, polar, equatorial, highland, snow, tz (non-DST offset worth testing).
import { cities as batch1 } from './cities.mjs'

export const extra = [
  // Myanmar and monsoon Asia
  ['Sittwe, Myanmar', 20.15, 92.90, ['monsoon']],
  ['Dawei, Myanmar', 14.08, 98.19, ['monsoon']],
  ['Mawlamyine, Myanmar', 16.49, 97.63, ['monsoon']],
  ['Myitkyina, Myanmar', 25.38, 97.40, ['monsoon']],
  ['Taunggyi, Myanmar', 20.78, 97.03, ['highland']],
  ['Naypyidaw, Myanmar', 19.75, 96.13, []],
  ['Mawsynram, India', 25.30, 91.58, ['monsoon']],
  ['Chittagong, Bangladesh', 22.36, 91.78, ['monsoon']],
  ['Kolkata, India', 22.57, 88.36, ['monsoon']],
  ['Colombo, Sri Lanka', 6.93, 79.86, ['equatorial']],
  ['Singapore', 1.35, 103.82, ['equatorial']],
  ['Kuala Lumpur, Malaysia', 3.14, 101.69, ['equatorial']],
  ['Ho Chi Minh City, Vietnam', 10.82, 106.63, ['monsoon']],
  ['Phnom Penh, Cambodia', 11.56, 104.92, ['monsoon']],
  ['Vientiane, Laos', 17.97, 102.63, ['monsoon']],
  // Equatorial and tropical elsewhere
  ['Quito, Ecuador', -0.18, -78.47, ['equatorial', 'highland']],
  ['Manaus, Brazil', -3.12, -60.02, ['equatorial']],
  ['Kinshasa, DR Congo', -4.44, 15.27, ['equatorial']],
  ['Kampala, Uganda', 0.35, 32.58, ['equatorial']],
  ['Dar es Salaam, Tanzania', -6.79, 39.21, []],
  ['Dakar, Senegal', 14.72, -17.47, []],
  ['Miami, United States', 25.76, -80.19, []],
  ['Havana, Cuba', 23.11, -82.37, []],
  // Deserts
  ['Phoenix, United States', 33.45, -112.07, ['desert']],
  ['Dubai, United Arab Emirates', 25.20, 55.27, ['desert']],
  ['Khartoum, Sudan', 15.50, 32.56, ['desert']],
  ['Calama, Chile', -22.46, -68.93, ['desert']],
  ['Alice Springs, Australia', -23.70, 133.88, ['desert']],
  ['Windhoek, Namibia', -22.56, 17.07, ['desert']],
  // Cold, polar and snow
  ['Fairbanks, United States', 64.84, -147.72, ['polar', 'snow']],
  ['Anchorage, United States', 61.22, -149.90, ['snow']],
  ['Nuuk, Greenland', 64.18, -51.69, ['polar', 'snow']],
  ['Tromso, Norway', 69.65, 18.96, ['polar', 'snow']],
  ['Longyearbyen, Svalbard', 78.22, 15.65, ['polar', 'snow']],
  ['Yakutsk, Russia', 62.03, 129.73, ['polar', 'snow']],
  ['Ulaanbaatar, Mongolia', 47.89, 106.91, ['snow', 'highland']],
  ['Ushuaia, Argentina', -54.80, -68.30, ['snow']],
  ['Moscow, Russia', 55.76, 37.62, ['snow']],
  ['Helsinki, Finland', 60.17, 24.94, ['snow']],
  ['Montreal, Canada', 45.50, -73.57, ['snow']],
  ['Chicago, United States', 41.88, -87.63, ['snow']],
  // Unusual UTC offsets without daylight saving
  ['Apia, Samoa', -13.83, -171.76, ['tz']],
  ['Kiritimati, Kiribati', 1.87, -157.43, ['tz', 'equatorial']],
  ['Nuku Hiva, French Polynesia', -8.91, -140.10, ['tz']],
  ['Honolulu, United States', 21.31, -157.86, ['tz']],
  ['Tehran, Iran', 35.69, 51.39, ['tz']],
  ['Kabul, Afghanistan', 34.53, 69.17, ['tz', 'highland']],
]

// Places whose names are easy to confuse. Each pair is asked about separately; the
// wrong answer reports the other place's observation.
export const twins = [
  [['Paris, France', 48.86, 2.35], ['Paris, Texas, United States', 33.66, -95.56]],
  [['Tbilisi, Georgia (the country)', 41.72, 44.79], ['Atlanta, Georgia (US state)', 33.75, -84.39]],
  [['Portland, Oregon, United States', 45.52, -122.68], ['Portland, Maine, United States', 43.66, -70.26]],
  [['San Jose, Costa Rica', 9.93, -84.08], ['San Jose, California, United States', 37.34, -121.89]],
  [['Valencia, Spain', 39.47, -0.38], ['Valencia, Venezuela', 10.16, -68.00]],
  [['Cordoba, Argentina', -31.42, -64.18], ['Cordoba, Spain', 37.89, -4.78]],
  [['Hyderabad, India', 17.39, 78.49], ['Hyderabad, Pakistan', 25.40, 68.36]],
  [['Perth, Australia', -31.95, 115.86], ['Perth, Scotland', 56.40, -3.43]],
  [['Kingston, Jamaica', 17.97, -76.79], ['Kingston, Ontario, Canada', 44.23, -76.49]],
  [['Santiago, Chile', -33.45, -70.67], ['Santiago, Dominican Republic', 19.45, -70.70]],
]

// Batch 1 cities keep their places; Kathmandu, Yangon and Darwin also have non-hour offsets.
const tzBatch1 = new Set(['Kathmandu, Nepal', 'Yangon, Myanmar', 'Darwin, Australia', 'Mumbai, India', 'Chennai, India'])
const snowBatch1 = new Set(['Oslo, Norway', 'Reykjavik, Iceland', 'Warsaw, Poland', 'Berlin, Germany', 'Toronto, Canada', 'Denver, United States', 'Seoul, South Korea', 'New York, United States'])
const desertBatch1 = new Set(['Riyadh, Saudi Arabia', 'Cairo, Egypt', 'Lima, Peru', 'Karachi, Pakistan'])

export const allCities = [
  ...batch1.map(([n, la, lo]) => [n, la, lo, [
    ...(tzBatch1.has(n) ? ['tz'] : []), ...(snowBatch1.has(n) ? ['snow'] : []), ...(desertBatch1.has(n) ? ['desert'] : []),
  ]]),
  ...extra,
  ...twins.flat().map(([n, la, lo]) => [n, la, lo, ['twin']]),
]
