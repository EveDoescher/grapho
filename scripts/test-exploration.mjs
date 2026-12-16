import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
const code = ts.transpileModule(await readFile(new URL('../src/lib/flowModel.ts', import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.ESNext, target:ts.ScriptTarget.ES2022}}).outputText;
const {buildFlowTree, buildSequence, indexSymbols, resolveType, structuralEdges, getEndpointsUsingSymbol, possibleDispatchTargets, resolveCallTarget} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const method = (name, calls = []) => ({id:name, name, calls, returnType:'void', parameters:[], startLine:1, endLine:20, httpMethod:null, routePath:null, soapOperation:null, throws:[], sqlTables:[]});
const symbol = (id, methods, fields=[]) => ({id, name:id, projectId:1, projectName:'Test', packageName:'test', kind:'Class', stereotype:'CLASS', superclass:null, implements:[], imports:[], filePath:id+'.java', startLine:1, endLine:20, fields, methods});
const call = (qualifier, methodName, line) => ({qualifier, methodName, line, argLiterals:[]});
const root = symbol('Root',[{...method('run',[call('worker','execute',3),call('worker','execute',5),call('unknown','send',6)]),httpMethod:'GET',routePath:'/test'}],[{name:'worker',fieldType:'Worker',required:false,maxLength:null}]);
const worker = symbol('Worker',[method('execute')]);
const snapshot = {symbols:[root,worker], edges:[{sourceId:'Root',targetId:'Worker',sourceMethod:'run',targetMethod:'execute',edgeKind:'CALLS',label:null}],projects:[],boundaries:[],projectLinks:[]};
let idx = indexSymbols(snapshot);
let tree = buildFlowTree(snapshot,idx,'Root','run');
assert.equal(tree.children.length,2);
assert.notEqual(tree.children[0].id,tree.children[1].id,'Repeated call sites must retain distinct identities');
assert.equal(tree.unresolvedCalls.length,1);
assert.ok(buildSequence(snapshot,idx,'Root','run').steps.some(s => s.label.includes('destino não confirmado')));
assert.equal(getEndpointsUsingSymbol(snapshot,idx,'Worker').length,1);
const structural = {...snapshot,edges:[{...snapshot.edges[0],edgeKind:'DEPENDS_ON'}]};
assert.equal(buildFlowTree(structural,indexSymbols(structural),'Root','run').children.length,0,'A field dependency is not execution of the first method');
const other = {...worker,id:'OtherWorker',projectId:2};
assert.equal(resolveType(indexSymbols({...snapshot,symbols:[worker,other]}),'Worker'),null,'Ambiguous types cannot silently pick a project');
assert.equal(resolveType(indexSymbols({...snapshot,symbols:[worker,other]}),'Worker',1)?.id,'Worker');
assert.equal(resolveType(indexSymbols(snapshot),'other.package.Worker',1),null,'A qualified type cannot silently resolve to a different package');
worker.superclass='Root';
assert.ok(structuralEdges(snapshot,idx).some(e=>e.edgeKind==='EXTENDS'&&e.sourceId==='Worker'&&e.targetId==='Root'));
const recursive = symbol('Recursive',[method('again',[call(null,'again',2)])]);
const rec = {...snapshot,symbols:[recursive],edges:[{sourceId:'Recursive',targetId:'Recursive',sourceMethod:'again',targetMethod:'again',edgeKind:'CALLS',label:null}]};
assert.equal(buildFlowTree(rec,indexSymbols(rec),'Recursive','again').limited,true);
const contract = {...symbol('Port',[method('execute')]),kind:'Interface'};
const impl = {...symbol('Impl',[method('execute')]),implements:['Port']};
const caller = symbol('Caller',[method('run',[call('port','execute',4)])],[{name:'port',fieldType:'Port',required:false,maxLength:null}]);
const dispatch = {...snapshot,symbols:[caller,contract,impl],edges:[
  {sourceId:'Port',targetId:'Impl',sourceMethod:null,targetMethod:null,edgeKind:'IMPLEMENTS',label:null},
  {sourceId:'Caller',targetId:'Impl',sourceMethod:'run',targetMethod:'execute',edgeKind:'CALLS',label:null}
]};
const dispatchIndex = indexSymbols(dispatch);
assert.equal(resolveCallTarget(dispatch,dispatchIndex,caller,caller.methods[0],caller.methods[0].calls[0]),null);
assert.deepEqual(possibleDispatchTargets(dispatch,dispatchIndex,caller,caller.methods[0],caller.methods[0].calls[0]).map(s=>s.id),['Impl']);
assert.deepEqual(possibleDispatchTargets(dispatch,dispatchIndex,caller,caller.methods[0],call('unknown','execute',4)),[]);
const dispatchTree = buildFlowTree(dispatch,dispatchIndex,'Caller','run');
assert.equal(dispatchTree.children.length,1);
assert.equal(dispatchTree.children[0].symbol.id,'Impl');
assert.equal(dispatchTree.children[0].confirmed,false,'Interface dispatch must remain visibly uncertain');
assert.equal(dispatchTree.unresolvedCalls.length,1,'The unresolved source call remains available as evidence');
const ordered = symbol('Ordered',[{...method('run',[call('unknown','afterQuery',8)]),
  sqlTables:['ORDERS','UNKNOWN'], sqlQueries:[{text:'SELECT * FROM ORDERS',line:4,kind:'sql_literal'}],
  throws:[{exceptionType:'Failure',condition:'invalid',line:6}]}]);
const orderedSnapshot = {...snapshot,symbols:[ordered],edges:[]};
const steps = buildSequence(orderedSnapshot,indexSymbols(orderedSnapshot),'Ordered','run').steps;
const sqlStep = steps.findIndex(s => s.to === 'table::ORDERS');
const errorStep = steps.findIndex(s => s.kind === 'error');
const callStep = steps.findIndex(s => s.label.includes('afterQuery'));
assert.ok(sqlStep < errorStep && errorStep < callStep, 'Known source lines must govern static ordering');
assert.equal(steps[errorStep].to,'Ordered','Exception propagation to the caller is not established');
assert.match(steps.find(s => s.to === 'table::UNKNOWN').detail,/não identificada/);
assert.match(steps.at(-1).label,/declarado/);
console.log('Exploration regression checks passed (call identity, unresolved calls, structural fallback, ambiguity, entrypoint reachability, inheritance, cycles).');
