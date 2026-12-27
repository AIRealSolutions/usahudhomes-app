// Research-only: public tax parcel snapshots, not a complete recorded-deed index.
const STATE = 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/FeatureServer/0'
const GUILFORD = 'https://gcgis.guilfordcountync.gov/arcgis/rest/services/GISDV/Parcels/FeatureServer/0'
const BRUNSWICK = 'https://bcgis.brunswickcountync.gov/arcgis/rest/services/Layers/TaxParcels/FeatureServer/0'
const ONSLOW = 'https://gismaps.onslowcountync.gov/server/rest/services/WEB_PUBLICATIONS/County_Map_Layers/MapServer/0'
const HUD = 'https://www.hudhomestore.gov/searchresult?citystate=NC'
const clean = v => String(v ?? '').trim().replace(/\s+/g, ' ')
const day = v => v == null || v === '' ? '' : new Date(v).toISOString().slice(0, 10)
const numberAddress = v => clean(v).replace(/^0+(?=\d+\s)/, '')
const bookPage = v => clean(v).replace(/^Deed Book\/Page:?\s*/i, '').replace(/^(\d+)-(\d+)$/, '$1/$2')
const ownerWhere = field => `(UPPER(${field}) LIKE '%HOUS%URB%' OR UPPER(${field}) LIKE '%SECRETARY%HOUS%' OR UPPER(${field}) LIKE '%SEC%HUD%' OR UPPER(${field}) LIKE '%HUD%SEC%' OR UPPER(${field}) IN ('HUD','U S HUD','US HUD','H U D'))`
const within = (v, from, to) => v && v >= from && v <= to

function validDay(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) && day(v) === v
}
export function validateSearch(input) {
  const { from, to, county = '' } = input || {}
  const today = day(Date.now())
  if (!validDay(from) || !validDay(to) || from > to || to > today ||
      Date.parse(to) - Date.parse(from) > 366 * 86400000) {
    throw new Error('Choose a valid past date range of at most one year.')
  }
  if (typeof county !== 'string' || (county && !/^[A-Za-z ]{1,30}$/.test(county))) {
    throw new Error('Enter a valid North Carolina county name.')
  }
  return { from, to, county: clean(county) }
}

async function arcgis(base, where, fields, fetcher) {
  const params = new URLSearchParams({ where, outFields: fields, returnGeometry: 'false', f: 'json' })
  const res = await fetcher(base + '/query?' + params, { signal: AbortSignal.timeout(55000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  if (json.error) throw new Error(json.error.message || 'ArcGIS query failed')
  if (!Array.isArray(json.features)) throw new Error('Unexpected parcel response')
  return { rows: json.features.map(f => f.attributes), truncated: Boolean(json.exceededTransferLimit) }
}
function nextDay(to) { return day(Date.parse(to) + 86400000) }
const dateCondition = (field, from, to) => `(${field} >= DATE '${from}' AND ${field} < DATE '${nextDay(to)}')`
function normalizeState(a) {
  const city = clean(a.scity)
  const address = numberAddress(a.siteadd || [a.saddno, a.saddstname, a.saddsttyp].filter(Boolean).join(' '))
  return { county: clean(a.cntyname), address, city, parcel: clean(a.parno), owner: clean(a.ownname),
    transferDate: day(a.sourcedate || a.saledate), dateType: a.sourcedate ? 'Source document date' : 'Tax-record sale date',
    deed: bookPage(a.sourceref), hasStructure: a.struct === 'Y' ? true : a.struct === 'N' ? false : null,
    assessedValue: a.parval ?? null, source: 'NC OneMap', sourceUrl: STATE, snapshotDate: day(a.transfdate) }
}
function parseUSDate(v) {
  if (!v) return ''
  const [m,d,y] = String(v).split('/')
  if (!m || !d || !y) return ''
  const iso = `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`
  return validDay(iso) ? iso : ''
}
function parseOnslowDate(v) {
  const m = clean(v).match(/^(\d{2})-([A-Z]{3})-(\d{2})$/i)
  if (!m) return ''
  const month = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'].indexOf(m[2].toUpperCase()) + 1
  const iso = `${Number(m[3]) >= 70 ? '19' : '20'}${m[3]}-${String(month).padStart(2,'0')}-${m[1]}`
  return month && validDay(iso) ? iso : ''
}
const sources = [
  {
    name: 'NC OneMap', url: STATE, scope: 'Statewide parcel snapshot',
    run: async ({from,to,county}, fetcher) => {
      const c = county ? ` AND UPPER(cntyname) = '${county.toUpperCase()}'` : ''
      const q = await arcgis(STATE, `${ownerWhere('ownname')} AND (${dateCondition('sourcedate',from,to)} OR ${dateCondition('saledate',from,to)})${c}`,
        'ownname,siteadd,scity,saddno,saddstname,saddsttyp,cntyname,sourcedate,saledate,sourceref,parno,parval,transfdate,struct', fetcher)
      return {...q, rows:q.rows.map(normalizeState)}
    },
  },
  {
    name:'Guilford GIS', url:GUILFORD, scope:'Guilford county', county:'Guilford',
    run: async ({from,to}, fetcher) => {
      const q=await arcgis(GUILFORD,`${ownerWhere('Owner')} AND ${dateCondition('DEED_DATE',from,to)}`,
        'Owner,LOCATION_ADDR,Deed,DEED_DATE,Total_Assessed,Total_Building_Value,Structure_Size,PIN',fetcher)
      return {...q, rows:q.rows.map(a=>({county:'Guilford',address:clean(a.LOCATION_ADDR),city:'',
        parcel:clean(a.PIN),owner:clean(a.Owner),transferDate:day(a.DEED_DATE),dateType:'County deed date',
        deed:bookPage(a.Deed),hasStructure:a.Total_Building_Value>0||a.Structure_Size>0,assessedValue:a.Total_Assessed??null,
        source:'Guilford GIS',sourceUrl:GUILFORD,snapshotDate:''}))}
    },
  },
  {
    name:'Brunswick GIS', url:BRUNSWICK, scope:'Brunswick county', county:'Brunswick',
    run: async (_,fetcher)=>{
      const q=await arcgis(BRUNSWICK,ownerWhere('Name1'),
        'Name1,ParcelNumber,HouseNumber,StreetName,StreetType,StreetDirection,DeedDate,DeedBook,DeedPage,ActualYearBuilt,CityDescription',fetcher)
      return {...q,rows:q.rows.map(a=>({county:'Brunswick',
        address:numberAddress([a.HouseNumber,a.StreetName,a.StreetType,a.StreetDirection].filter(Boolean).join(' ')),
        city:a.CityDescription==='00'?'':clean(a.CityDescription),parcel:clean(a.ParcelNumber),owner:clean(a.Name1),
        transferDate:parseUSDate(a.DeedDate),dateType:'County deed date',deed:[a.DeedBook,a.DeedPage].filter(Boolean).join('/'),
        hasStructure:a.ActualYearBuilt?true:null,assessedValue:null,source:'Brunswick GIS',sourceUrl:BRUNSWICK,snapshotDate:''}))}
    },
  },
  {
    name:'Onslow GIS',url:ONSLOW,scope:'Onslow county',county:'Onslow',
    run:async (_,fetcher)=>{
      const q=await arcgis(ONSLOW,ownerWhere('OWNER1'),
        'OWNER1,PHYSICALADDRESS,PHYSICALCITY,BOOK,PAGE,SALEDATE,TAXMARKETVALUE,HEATEDSQUAREFEET,PARID',fetcher)
      return {...q,rows:q.rows.map(a=>({county:'Onslow',address:clean(a.PHYSICALADDRESS),city:clean(a.PHYSICALCITY),
        parcel:clean(a.PARID),owner:clean(a.OWNER1),transferDate:parseOnslowDate(a.SALEDATE),dateType:'County sale date',
        deed:[a.BOOK,a.PAGE].filter(Boolean).join('/'),hasStructure:a.HEATEDSQUAREFEET>0?true:null,
        assessedValue:a.TAXMARKETVALUE??null,source:'Onslow GIS',sourceUrl:ONSLOW,snapshotDate:''}))}
    },
  },
]
export function canonicalAddress(v) {
  return numberAddress(v).toUpperCase()
    .replace(/\bNORTH\b/g,'N').replace(/\bSOUTH\b/g,'S').replace(/\bEAST\b/g,'E').replace(/\bWEST\b/g,'W')
    .replace(/\bSTREET\b/g,'ST').replace(/\bDRIVE\b/g,'DR').replace(/\bROAD\b/g,'RD')
    .replace(/\bCOURT\b/g,'CT').replace(/\bLANE\b/g,'LN').replace(/\bAVENUE\b/g,'AVE')
    .replace(/\bTRAIL\b/g,'TRL').replace(/[^A-Z0-9]/g,'')
}
const canonicalParcel = (county, parcel) => county.toLowerCase()==='guilford' ? clean(parcel).split('-')[0] : clean(parcel).replace(/[^A-Z0-9]/gi,'').toUpperCase()
export function mergeParcels(rows) {
  const merged=new Map()
  for(const row of rows) {
    const key = row.county.toLowerCase()+'|'+(canonicalParcel(row.county,row.parcel)||canonicalAddress(row.address))
    const prev=merged.get(key)
    if(!prev){merged.set(key,row);continue}
    // County data resolves missing state fields; keep both evidence links and prefer newer date.
    const better=(row.transferDate>prev.transferDate || (row.transferDate===prev.transferDate && row.source!=='NC OneMap'))?row:prev
    const other=better===row?prev:row
    merged.set(key,{...other,...better,address:better.address||other.address,city:better.city||other.city,
      hasStructure:better.hasStructure??other.hasStructure,assessedValue:better.assessedValue??other.assessedValue,
      snapshotDate:better.snapshotDate||other.snapshotDate,
      evidence:[...new Set([...(prev.evidence||[prev.sourceUrl]),...(row.evidence||[row.sourceUrl])])]})
  }
  return [...merged.values()]
}
export function parseHudFeed(html) {
  const match=html.match(/id=["']available_prop["'][^>]*value=["']([^"']*)/i)
  if(!match) throw new Error('HUD listing feed was not found')
  const rows=JSON.parse(match[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>'))
  if(!Array.isArray(rows)) throw new Error('Invalid HUD listing feed')
  return rows
}
function possibleAddressRange(address, listingAddress) {
  const property=numberAddress(address).match(/^(\d+)\s+(.+)$/)
  const listing=numberAddress(listingAddress).match(/^(\d+)\s*[-–]\s*(\d+)\s+(.+)$/)
  if(!property||!listing)return false
  return Number(property[1])>=Number(listing[1])&&Number(property[1])<=Number(listing[2])&&
    canonicalAddress(property[2])===canonicalAddress(listing[3])
}
export function matchListings(rows, listings) {
  return rows.map(row=>{
    const normalized=canonicalAddress(row.address)
    const matches=listings===null?[]:listings.filter(p=>normalized && canonicalAddress(p.propertyAddress)===normalized && clean(p.propertyCounty).toLowerCase()===row.county.toLowerCase())
    const rangeMatches=listings===null||matches.length?[]:listings.filter(p=>clean(p.propertyCounty).toLowerCase()===row.county.toLowerCase()&&possibleAddressRange(row.address,p.propertyAddress))
    const match=matches.length===1?matches[0]:null
    const possible=rangeMatches.length===1?rangeMatches[0]:null
    const caseNumber=(match||possible)?.propertyCaseNumber||null
    return {...row,listingStatus:row.hasStructure===false?'Vacant parcel':listings===null?'HUD feed unavailable':match?'Listed in HUD feed':(matches.length||rangeMatches.length>1)?'Multiple matches - review':possible?'Possible address range match - review':'Not found in HUD feed',
      caseNumber,listingUrl:caseNumber?`https://www.hudhomestore.gov/propertydetail?caseNumber=${encodeURIComponent(caseNumber)}`:null}
  })
}
export async function searchDeeds(input,fetcher=fetch) {
  const filters=validateSearch(input)
  const enabled=sources.filter(s=>!filters.county||!s.county||s.county.toLowerCase()===filters.county.toLowerCase())
  const [results,hudResult]=await Promise.all([
    Promise.all(enabled.map(async s=>{
      try {const result=await s.run(filters,fetcher);return {name:s.name,url:s.url,scope:s.scope,ok:true,...result}}
      catch(e){return {name:s.name,url:s.url,scope:s.scope,ok:false,error:String(e.message),rows:[],truncated:false}}
    })),
    (async()=>{try{const response=await fetcher(HUD,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(25000)});if(!response.ok)throw new Error(`HTTP ${response.status}`)
      return {ok:true,rows:parseHudFeed(await response.text())}}catch(e){return {ok:false,error:String(e.message),rows:null}}})()
  ])
  const rows=mergeParcels(results.flatMap(r=>r.rows).filter(r=>within(r.transferDate,filters.from,filters.to)))
  const candidates=matchListings(rows,hudResult.rows).sort((a,b)=>b.transferDate.localeCompare(a.transferDate)||a.county.localeCompare(b.county))
  return {success:results.some(r=>r.ok),filters,checkedAt:new Date().toISOString(),candidates,
    sources:results.map(({rows,...s})=>({...s,returned:rows.length})),hudFeed:{ok:hudResult.ok,url:HUD,error:hudResult.error,count:hudResult.rows?.length??null},
    caveat:'Research leads from property ownership snapshots, not a complete recorded-deed history. Dates may be deed or sale dates, not recording dates. Missing from HUD listings is not proof of future availability; confirm original recorded deed and subsequent conveyances.'}
}
export async function handleDeedResearch(req,res) {
  if(req.method!=='POST')return res.status(405).json({success:false,error:'Use POST'})
  let filters
  try {filters=validateSearch(req.body)} catch(e){return res.status(400).json({success:false,error:e.message})}
  const result=await searchDeeds(filters)
  return res.status(result.success?200:502).json(result)
}
