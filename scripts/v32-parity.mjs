import fs from 'node:fs'; import zlib from 'node:zlib';
import {analyzeV32} from '../src/lib/procurement-v32.ts';
import {computeIndicatorScore} from '../src/lib/indicator-score-v32.ts';
const d=JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('../test-fixtures/v32/fixture.json.gz',import.meta.url))).toString('utf8'));
const selections=['1','2','3','12','13','23','123'];
let failures=[]; let output=['municipality,months,scenario,view,selection,expected,actual,status'];
const close=(a,b)=>a===null ? b===null : b!==null && Math.abs(a-b)<=1e-9;
for (const e of d.expected_metrics) {
  const x=analyzeV32(d.records_overlay,d.contractors_raw,e.municipality,Number(e.months),e.scenario,e.view);
  const a=x.analysis;
  const fields={n:a.totalContracts,i1_num:a.singleBid.num,i1_den:a.singleBid.den,
    i1_uncomputable:a.singleBid.notComputable,i1_out_of_scope:a.singleBid.outOfScope,
    i2_num:a.nonCompetitive.num,i2_den:a.nonCompetitive.den,i2_unknown:a.nonCompetitive.unknown,
    i3_num:x.i3_num,i3_den:x.i3_den,contractor_missing:x.contractor_missing,
    i1_coverage_den:x.i1_coverage_den,pending_manual_n:x.pending_manual_n,proxy_n:x.proxy_n};
  for (const [k,v] of Object.entries(fields)) if(v!==Number(e[k])) failures.push({e,k,v});
  if(x.top_contractor_keys!==e.top_contractor_keys) failures.push({e,k:'top_contractor_keys',v:x.top_contractor_keys});
  for(const sel of selections) {
    const expected=e['B_'+sel]===''?null:Number(e['B_'+sel]);
    const actual=computeIndicatorScore(a,{single:sel.includes('1'),noncomp:sel.includes('2'),repeat:sel.includes('3')}).value;
    const ok=close(expected,actual); if(!ok) failures.push({e,sel,actual});
    output.push([e.municipality,e.months,e.scenario,e.view,sel,expected??'',actual??'',ok?'PASS':'FAIL'].join(','));
  }
}
// Critical null semantics: empty population is not zero; missing one component
// must not suppress valid scores for selections that do not include it.
const empty=analyzeV32([],[],'M',3,'original_v3','historical_2026_03_31').analysis;
for (const s of selections) if(computeIndicatorScore(empty,{single:s.includes('1'),noncomp:s.includes('2'),repeat:s.includes('3')}).value!==null) failures.push({empty:s});
const partial={totalContracts:1,singleBid:{num:0,den:0,notComputable:0,outOfScope:1},nonCompetitive:{num:1,den:1,unknown:0},contractors:[]};
if(computeIndicatorScore(partial,{single:false,noncomp:true,repeat:false}).value!==100) failures.push({partial:'I2'});
if(computeIndicatorScore(partial,{single:true,noncomp:true,repeat:false}).value!==null) failures.push({partial:'B12'});
fs.writeFileSync('/tmp/v32_parity_4788.csv',output.join('\n')+'\n');
fs.writeFileSync('/tmp/v32_parity_result.json',JSON.stringify({metric_rows:d.expected_metrics.length,score_checks:output.length-1,scenario_view_grids:6,selections_per_grid:798,failures:failures.length,tolerance:1e-9,scope:'offline TypeScript vs shipped Python v3.2; not live Supabase/UI',details:failures},null,2));
console.log(JSON.stringify({metric_rows:684,score_checks:output.length-1,failures:failures.length}));
if(failures.length) process.exit(1);
