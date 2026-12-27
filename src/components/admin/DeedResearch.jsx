import React, { useState } from 'react'
import { Search, Download, Loader2, ExternalLink, AlertCircle } from 'lucide-react'
import { supabase } from '../../config/supabase'

const day = date => date.toISOString().slice(0, 10)
const today = () => day(new Date())
function lookback() { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear()-1); return day(d) }
const fmtMoney = n => n==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n)
const columns = ['transferDate','dateType','county','address','city','parcel','deed','owner','hasStructure','assessedValue','source','sourceUrl','snapshotDate','listingStatus','caseNumber','listingUrl']
function csvCell(value) {
  let s = String(value ?? '')
  // Prevent imported values from being interpreted as spreadsheet formulas.
  if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g,'""') + '"'
}
function exportCsv(rows, from, to) {
  const csv = [columns.join(','), ...rows.map(row=>columns.map(key=>csvCell(row[key])).join(','))].join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=`NC-HUD-deed-leads-${from}-${to}.csv`;a.click();URL.revokeObjectURL(url)
}
export default function DeedResearch() {
  const [from,setFrom]=useState(lookback)
  const [to,setTo]=useState(today)
  const [county,setCounty]=useState('')
  const [result,setResult]=useState(null)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(false)
  const [includeVacant,setIncludeVacant]=useState(false)
  const [onlyUnlisted,setOnlyUnlisted]=useState(false)
  const [query,setQuery]=useState('')
  async function run(e) {
    e.preventDefault();setLoading(true);setError('');setResult(null);setOnlyUnlisted(false)
    try {
      const {data:{session}}=await supabase.auth.getSession()
      if(!session?.access_token)throw new Error('Please sign in as an administrator.')
      const response=await fetch('/api/hud?action=deed-research',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},body:JSON.stringify({from,to,county})})
      const data=await response.json().catch(()=>null)
      if(!data)throw new Error(`Research service returned HTTP ${response.status}.`)
      if(data.sources)setResult(data)
      if(!response.ok||!data.success)throw new Error(data.error||'No parcel source could be queried. Review source status below.')
    } catch(e) {setError(e.message)} finally{setLoading(false)}
  }
  const all=result?.candidates||[]
  const listed=all.filter(r=>r.listingStatus==='Listed in HUD feed').length
  const unlisted=all.filter(r=>r.listingStatus==='Not found in HUD feed').length
  const rows=all.filter(r=>(includeVacant||r.hasStructure!==false)&&(!onlyUnlisted||r.listingStatus==='Not found in HUD feed')&&
    (!query.trim()||[r.address,r.city,r.county,r.parcel,r.deed].some(v=>String(v||'').toLowerCase().includes(query.trim().toLowerCase()))))
  return <div className="p-4 sm:p-6 space-y-5">
    <div className="flex items-start gap-3">
      <div className="rounded-xl bg-teal-100 p-3 text-teal-800"><Search className="w-6 h-6"/></div>
      <div><h2 className="text-2xl font-bold text-gray-900">HUD Deed Research</h2>
        <p className="text-sm text-gray-600">Discover prospective HUD inventory before it appears on HUD Home Store. North Carolina pilot.</p></div>
    </div>
    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">Public parcel records can lag deed recording and only reflect a snapshot of ownership. A missing listing does not mean a property is available or will be listed. Confirm the deed, later transfers, and HUD status independently.</div>
    <form onSubmit={run} className="bg-white border rounded-xl p-4 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <label className="text-sm font-medium text-gray-700">From<input required type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)} className="mt-1 w-full border rounded-md p-2"/></label>
        <label className="text-sm font-medium text-gray-700">Through<input required type="date" value={to} min={from} max={today()} onChange={e=>setTo(e.target.value)} className="mt-1 w-full border rounded-md p-2"/></label>
        <label className="text-sm font-medium text-gray-700">County (optional)<input maxLength={30} value={county} placeholder="All NC counties" onChange={e=>setCounty(e.target.value)} className="mt-1 w-full border rounded-md p-2"/></label>
        <div className="flex items-end"><button disabled={loading} className="w-full flex justify-center items-center gap-2 rounded-md bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white p-2.5 font-semibold">{loading?<Loader2 className="w-4 h-4 animate-spin"/>:<Search className="w-4 h-4"/>}{loading?'Searching records…':'Run research'}</button></div>
      </div>
      <p className="text-xs text-gray-500">Searches statewide NC OneMap and current public GIS where integrated (Brunswick, Guilford, Onslow), plus the live HUD listing feed. The maximum interval is 366 days; a full search may take a minute.</p>
    </form>
    {error&&<div role="alert" className="flex gap-2 bg-red-50 border border-red-200 rounded-lg p-3 text-red-800"><AlertCircle className="w-5 h-5 shrink-0"/>{error}</div>}
    {result&&<>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[['Parcel candidates',all.length],['Structures',all.filter(r=>r.hasStructure===true).length],['Listed in HUD feed',result.hudFeed.ok?listed:'Unavailable'],['Not found in feed',result.hudFeed.ok?unlisted:'Unavailable']].map(([label,n])=><div key={label} className="rounded-xl border bg-white p-4"><p className="text-xs font-medium text-gray-500">{label}</p><strong className="text-2xl text-gray-900">{n}</strong></div>)}
      </div>
      <details className="bg-white border rounded-xl p-4" open><summary className="font-semibold cursor-pointer">Source coverage and health</summary>
        <div className="mt-3 text-sm space-y-2">{result.sources.map(s=><div key={s.name} className="flex flex-wrap items-center gap-2"><a className="font-medium text-teal-700 hover:underline" href={s.url} target="_blank" rel="noreferrer">{s.name}</a><span className={s.ok?'text-green-700':'text-red-700'}>{s.ok?`${s.returned} records read`:'Unavailable: '+s.error}</span>{s.truncated&&<span className="text-amber-700">Truncated results</span>}<span className="text-gray-500">{s.scope}</span></div>)}
        <div className="text-gray-600">HUD Home Store: {result.hudFeed.ok?`${result.hudFeed.count} NC listings read`:'Unavailable; listing status unknown'} · Checked {new Date(result.checkedAt).toLocaleString()}</div></div>
      </details>
      <div className="bg-white border rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b">
          <input aria-label="Filter results" placeholder="Filter address, parcel or county" value={query} onChange={e=>setQuery(e.target.value)} className="border rounded-md p-2 text-sm w-full sm:w-64"/>
          <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={includeVacant} onChange={e=>setIncludeVacant(e.target.checked)}/>Include vacant parcels</label>
          <label className="text-sm flex items-center gap-2"><input type="checkbox" disabled={!result.hudFeed.ok} checked={onlyUnlisted} onChange={e=>setOnlyUnlisted(e.target.checked)}/>Not found in HUD feed</label>
          <button disabled={!rows.length} onClick={()=>exportCsv(rows,result.filters.from,result.filters.to)} className="ml-auto flex gap-2 items-center border rounded-md p-2 text-sm font-semibold disabled:opacity-40"><Download className="w-4 h-4"/>CSV ({rows.length})</button>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-gray-50 text-gray-600"><tr>{['Transfer date','Property','County','Parcel / deed','Tax value','HUD feed','Evidence'].map(h=><th key={h} className="p-3 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map((r,i)=><tr key={r.county+'|'+r.parcel+'|'+i} className="hover:bg-gray-50">
            <td className="p-3 whitespace-nowrap"><div className="font-medium">{r.transferDate}</div><div className="text-xs text-gray-500">{r.dateType}</div></td>
            <td className="p-3 min-w-48"><div className="font-medium">{r.address||'Address not supplied'}</div><div className="text-xs text-gray-500">{r.city}{r.hasStructure===false?' · Vacant':r.hasStructure===null?' · Structure unknown':''}</div></td>
            <td className="p-3">{r.county}</td><td className="p-3 whitespace-nowrap"><div>{r.parcel}</div><div className="text-xs text-gray-500">{r.deed||'No deed reference'}</div></td>
            <td className="p-3 whitespace-nowrap">{fmtMoney(r.assessedValue)}</td>
            <td className="p-3 min-w-40"><span className={r.listingStatus==='Listed in HUD feed'?'text-green-700':r.caseNumber?'text-amber-700':'text-gray-600'}>{r.listingStatus}</span>{r.listingUrl&&<a href={r.listingUrl} target="_blank" rel="noreferrer" className="block text-teal-700 underline">{r.caseNumber}</a>}</td>
            <td className="p-3 min-w-40"><a target="_blank" rel="noreferrer" href={r.sourceUrl} className="text-teal-700 flex items-center gap-1">{r.source}<ExternalLink className="w-3 h-3"/></a><div className="text-xs text-gray-500">{r.snapshotDate?`Snapshot: ${r.snapshotDate}`:'County retrieval'}</div></td>
          </tr>)}</tbody></table></div>
        {!rows.length&&<p className="p-8 text-center text-gray-500">No candidates match the selected filters. Check source coverage before concluding that there were no transfers.</p>}
      </div>
      <p className="text-sm text-gray-500">{result.caveat}</p>
    </>}
  </div>
}
