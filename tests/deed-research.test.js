import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateSearch,mergeParcels,matchListings,parseHudFeed,searchDeeds,canonicalAddress} from '../api/_deed-research.js'
const to=new Date().toISOString().slice(0,10)
const from=new Date(Date.parse(to)-30*86400000).toISOString().slice(0,10)
test('rejects invalid ranges and SQL syntax in county',()=>{
  assert.throws(()=>validateSearch({from:'2026-02-30',to}))
  assert.throws(()=>validateSearch({from,to,county:"x' OR 1=1"}))
  assert.throws(()=>validateSearch({from:'2000-01-01',to}))
  assert.deepEqual(validateSearch({from,to,county:'Guilford'}),{from,to,county:'Guilford'})
})
test('normalizes addresses and merges supplementary county evidence without merging separate parcels',()=>{
  assert.equal(canonicalAddress('0006879 West Wilson Street'),canonicalAddress('6879 W Wilson St'))
  const a={county:'Guilford',parcel:'123-000',address:'',city:'High Point',transferDate:from,source:'NC OneMap',sourceUrl:'state',hasStructure:true}
  const b={county:'Guilford',parcel:'123',address:'515 Shadybrook Road',city:'',transferDate:from,source:'Guilford GIS',sourceUrl:'county',hasStructure:true}
  const c={...b,parcel:'124',hasStructure:false}
  const merged=mergeParcels([a,b,c])
  assert.equal(merged.length,2)
  assert.equal(merged[0].city,'High Point')
  assert.equal(merged[0].address,'515 Shadybrook Road')
  assert.deepEqual(merged[0].evidence,['state','county'])
})
test('matches only exact normalized address and county, and labels an unavailable feed',()=>{
  const row={address:'515 Shadybrook Road',county:'Guilford',hasStructure:true}
  const listing={propertyAddress:'515 Shadybrook Rd',propertyCounty:'Guilford',propertyCaseNumber:'123-456'}
  assert.equal(matchListings([row],[listing])[0].caseNumber,'123-456')
  assert.equal(matchListings([row],[{...listing,propertyCounty:'Other'}])[0].listingStatus,'Not found in HUD feed')
  assert.equal(matchListings([row],null)[0].listingStatus,'HUD feed unavailable')
  assert.equal(matchListings([{...row,hasStructure:false}],[listing])[0].listingStatus,'Vacant parcel')
})
test('parses the live HUD feed representation and rejects a changed page',()=>{
  const raw='{"propertyAddress":"Test"}'
  assert.equal(parseHudFeed('<input id="available_prop" value="['+raw.replace(/"/g,'&quot;')+']">')[0].propertyAddress,'Test')
  assert.throws(()=>parseHudFeed('<html>blocked</html>'))
})
test('returns partial source status and does not identify missing listings when HUD is unavailable',async()=>{
  const fake=async url=>{
    if(url.includes('hudhomestore'))return {ok:false,status:503}
    if(url.includes('nconemap'))return {ok:true,json:async()=>({features:[{attributes:{
      cntyname:'Guilford',siteadd:'515 Shadybrook Rd',parno:'123-000',struct:'Y',
      ownname:'SECRETARY OF HOUSING AND URBAN DEVELOPMENT',sourcedate:Date.parse(from),sourceref:'Deed Book/Page 10/20'
    }}]})}
    return {ok:false,status:503}
  }
  const result=await searchDeeds({from,to,county:'Guilford'},fake)
  assert.equal(result.success,true)
  assert.equal(result.sources.length,2)
  assert.equal(result.sources.filter(x=>x.ok).length,1)
  assert.equal(result.candidates[0].listingStatus,'HUD feed unavailable')
})
test('range address is flagged for review instead of counted as exact or missing',()=>{
  const row={address:'404 High St',county:'Nash',hasStructure:true}
  const listing={propertyAddress:'404-406 High St',propertyCounty:'Nash',propertyCaseNumber:'381-951835'}
  assert.equal(matchListings([row],[listing])[0].listingStatus,'Possible address range match - review')
  assert.equal(matchListings([row],[listing])[0].caseNumber,'381-951835')
})
