import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
const code = ts.transpileModule(await readFile(new URL('../src/lib/flowModel.ts', import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.ESNext, target:ts.ScriptTarget.ES2022}}).outputText;
const {buildFlowTree, buildSequence, buildFieldTree, connectControlFlow, flowCallText, flowMethodEvents, indexSymbols, listEntryPoints, methodControlFlow, parseParam, resolveType, structuralEdges, getEndpointsUsingSymbol, possibleDispatchTargets, resolveCallTarget, visibleControlFlow} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const placementCode = ts.transpileModule(await readFile(new URL('../src/lib/flowEnumPlacement.ts', import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.ESNext, target:ts.ScriptTarget.ES2022}}).outputText;
const { placeFlowEnum } = await import('data:text/javascript;base64,' + Buffer.from(placementCode).toString('base64'));
const owner = { x: 350, y: 200, width: 286, height: 160 };
const besideOwner = placeFlowEnum(owner, [], 'right', 270, 210, 64);
assert.equal(besideOwner.left, 700, 'Keep the preferred side when the enum fits beside the flow card');
const neighbor = { x: 660, y: 180, width: 340, height: 240 };
const aroundNeighbor = placeFlowEnum(owner, [neighbor], 'right', 270, 210, 64);
assert.equal(aroundNeighbor.left, besideOwner.left, 'Keep the enum on its original side when it must move past a neighbor');
assert.equal(aroundNeighbor.top, neighbor.y + neighbor.height + 12, 'Leave clearance between the enum and a neighboring flow card');
const offsetX = 1200;
const offsetY = -500;
const shift = rectangle => ({ ...rectangle, x: rectangle.x + offsetX, y: rectangle.y + offsetY });
const shifted = placeFlowEnum(shift(owner), [shift(neighbor)], 'right', 270, 210, 64);
assert.deepEqual([shifted.left - offsetX, shifted.top - offsetY], [aroundNeighbor.left, aroundNeighbor.top],
  'Position the enum relative to the diagram without using viewport boundaries');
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
const incomingCache = idx.incomingCalls;
assert.equal(getEndpointsUsingSymbol(snapshot,idx,'Worker').length,1);
assert.equal(idx.incomingCalls,incomingCache,'Repeated inspector queries should reuse the reverse call index');
const structural = {...snapshot,edges:[{...snapshot.edges[0],edgeKind:'DEPENDS_ON'}]};
assert.equal(buildFlowTree(structural,indexSymbols(structural),'Root','run').children.length,0,'A field dependency is not execution of the first method');
const other = {...worker,id:'OtherWorker',projectId:2};
assert.equal(resolveType(indexSymbols({...snapshot,symbols:[worker,other]}),'Worker'),null,'Ambiguous types cannot silently pick a project');
assert.equal(resolveType(indexSymbols({...snapshot,symbols:[worker,other]}),'Worker',1)?.id,'Worker');
assert.equal(resolveType(indexSymbols(snapshot),'other.package.Worker',1),null,'A qualified type cannot silently resolve to a different package');
const foreignWorker = {...worker,id:'ForeignWorker',packageName:'foreign'};
const ownerWithoutImport = {...root,packageName:'caller'};
const contextIndex = indexSymbols({...snapshot,symbols:[ownerWithoutImport,foreignWorker]});
assert.equal(resolveType(contextIndex,'Worker',ownerWithoutImport),null,'A unique name in another package is not enough to identify a type');
assert.equal(buildFieldTree(contextIndex,ownerWithoutImport)[0].children.length,0,'Unknown DTO fields must not acquire an unrelated class');
const explicitOwner = {...ownerWithoutImport,imports:['foreign.Worker']};
assert.equal(resolveType(contextIndex,'Worker',explicitOwner)?.id,'ForeignWorker','An explicit import supplies package context');
const alternateWorker = {...foreignWorker,id:'AlternateWorker',packageName:'alternate'};
const conflictingIndex = indexSymbols({...snapshot,symbols:[ownerWithoutImport,foreignWorker,alternateWorker]});
assert.equal(resolveType(conflictingIndex,'Worker',{...ownerWithoutImport,imports:['foreign.*','alternate.*']}),null,'Conflicting wildcard imports remain ambiguous');
assert.equal(resolveType(conflictingIndex,'Worker',{...ownerWithoutImport,imports:['foreign.Worker','alternate.Worker']}),null,'Conflicting explicit imports remain ambiguous');
const externalWorker = {...foreignWorker,projectId:2};
const projectOwner = {...ownerWithoutImport,imports:['foreign.Worker']};
const unrelatedProjects = [{id:1,groupId:'app',artifactId:'app',dependencies:[{groupId:'other',artifactId:'shared'}]}, {id:2,groupId:'right',artifactId:'shared',dependencies:[]}];
const unrelatedSnapshot = {...snapshot,projects:unrelatedProjects,symbols:[projectOwner,externalWorker]};
assert.equal(resolveType(indexSymbols(unrelatedSnapshot),'Worker',projectOwner),null,'Different Maven groups do not establish visibility');
const declaredSnapshot = {...unrelatedSnapshot,projects:[{...unrelatedProjects[0],dependencies:[{groupId:'right',artifactId:'shared',version:'1'}]},{...unrelatedProjects[1],artifactVersion:'1'}]};
assert.equal(resolveType(indexSymbols(declaredSnapshot),'Worker',projectOwner)?.id,'ForeignWorker','Matching project coordinates allow an imported type');
const differentVersionSnapshot = {...declaredSnapshot,projects:[declaredSnapshot.projects[0],{...declaredSnapshot.projects[1],artifactVersion:'2'}]};
assert.equal(resolveType(indexSymbols(differentVersionSnapshot),'Worker',projectOwner),null,'A different known version must not be used as a contract type');
const rangeSnapshot = {...declaredSnapshot,projects:[{...declaredSnapshot.projects[0],dependencies:[{groupId:'right',artifactId:'shared',version:'[1,3)'}]},declaredSnapshot.projects[1]]};
assert.equal(resolveType(indexSymbols(rangeSnapshot),'Worker',projectOwner),null,'An unverified version cannot be presented as a resolved contract type');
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
const [dispatchEvent] = flowMethodEvents(dispatchTree);
assert.equal(dispatchEvent.kind, 'call');
assert.equal(dispatchEvent.unresolved, true);
assert.deepEqual(dispatchEvent.targets.map(target => target.symbol.id), ['Impl']);
assert.equal(flowCallText({...dispatchEvent.call, arguments:['request.getId()', 'true']}), 'port.execute(request.getId(), true)');
const ordered = symbol('Ordered',[{...method('run',[call('unknown','afterQuery',8)]),
  conditions:[{text:'(invalid)',line:5,kind:'if_statement'}],
  sqlTables:['ORDERS','UNKNOWN'], sqlQueries:[{text:'SELECT * FROM ORDERS',line:4,kind:'sql_literal'}],
  returnSites:[{expression:'new Result()', condition:'!((invalid))',line:10}],
  throws:[{exceptionType:'Failure',condition:'invalid',line:6}]}]);
const orderedSnapshot = {...snapshot,symbols:[ordered],edges:[]};
const orderedTree = buildFlowTree(orderedSnapshot,indexSymbols(orderedSnapshot),'Ordered','run');
assert.deepEqual(flowMethodEvents(orderedTree).map(({kind, line}) => [kind, line]),
  [['sql', 4], ['condition', 5], ['throw', 6], ['call', 8], ['return', 10]]);
const callStepAt = index => ({kind:'call', index});
const control = connectControlFlow('entry', [
  {kind:'decision', condition:'valid', line:1, whenTrue:[
    callStepAt(0),
    {kind:'decision', condition:'cached', line:2, whenTrue:[{kind:'return', index:0}], whenFalse:[callStepAt(1)]},
  ], whenFalse:[callStepAt(2)]},
  callStepAt(3),
  {kind:'return', index:1},
]);
const nodeForCall = index => control.nodes.find(node => node.instruction.kind === 'call' && node.instruction.index === index).id;
const [outer, inner] = control.nodes.filter(node => node.instruction.kind === 'decision');
assert.deepEqual(control.edges.filter(edge => edge.source === outer.id).map(edge => [edge.label, edge.target]),
  [['yes', nodeForCall(0)], ['no', nodeForCall(2)]]);
assert.ok(control.edges.some(edge => edge.source === nodeForCall(0) && edge.target === inner.id));
assert.deepEqual(control.edges.filter(edge => edge.target === nodeForCall(3)).map(edge => edge.source), [nodeForCall(1), nodeForCall(2)]);
assert.equal(control.returns[0].from[0].id, inner.id);
assert.equal(control.returns[0].from[0].label, 'yes');
assert.deepEqual(control.continues, []);
const earlyThrow = connectControlFlow('entry', [
  {kind:'decision', condition:'invalid', line:1, whenTrue:[{kind:'throw', index:0}], whenFalse:[]}, callStepAt(0),
]);
assert.deepEqual(earlyThrow.edges.slice(1).map(edge => [edge.label, earlyThrow.nodes.find(node => node.id === edge.target).instruction.kind]),
  [['yes', 'throw'], ['no', 'call']]);

const legacyMethod = {...ordered.methods[0],
  conditions:[{text:'(a)',line:1,kind:'if_statement'},{text:'(b)',line:3,kind:'if_statement'},{text:'(c)',line:4,kind:'if_statement'}],
  throws:[], returnSites:[], calls:[{...call('port','send',5),condition:'(((a)) && ((b))) && (!((c)))'}],
};
const legacyTree = {...orderedTree, method:legacyMethod, throws:[]};
const [legacyA] = methodControlFlow(legacyTree);
assert.equal(legacyA.condition, '(a)');
assert.equal(legacyA.whenTrue[0].condition, '(b)');
assert.equal(legacyA.whenTrue[0].whenTrue[0].condition, '(c)');
assert.equal(legacyA.whenTrue[0].whenTrue[0].whenFalse[0].kind, 'call');

const authCalls = [
  call('request','email',1), call('email','trim',1), call('repository','findByEmail',2),
  call('user','getActive',3), call('encoder','matches',5), call('tokens','generateToken',7),
  {...call('LoginResponse','LoginResponse',8), callKind:'constructor'},
];
const authMethod = {...method('login', authCalls), controlFlow:[
  callStepAt(0), callStepAt(1), callStepAt(2), callStepAt(3),
  {kind:'decision', condition:'active', line:3, whenTrue:[], whenFalse:[{kind:'throw', index:0}]},
  callStepAt(4),
  {kind:'decision', condition:'(!passwordMatches)', line:6, whenTrue:[{kind:'throw', index:1}], whenFalse:[]},
  callStepAt(5), callStepAt(6), {kind:'return',index:0},
]};
const authSymbol = symbol('AuthService',[authMethod],[{name:'repository',fieldType:'UserRepository'}]);
const repository = symbol('UserRepository',[]);
const tokenMethod = method('generateToken',[]);
const getActive = method('getActive',[]);
const authTree = {...legacyTree, method:authMethod, symbol:authSymbol, children:[
  {...legacyTree, callSite:authCalls[3], method:getActive, symbol:{...symbol('User',[getActive]), stereotype:'DB'}},
  {...legacyTree, callSite:authCalls[5], method:tokenMethod, symbol:symbol('TokenService',[tokenMethod])},
]};
const authPlan = visibleControlFlow(authTree, indexSymbols({...snapshot, symbols:[authSymbol, repository]}));
assert.deepEqual(authPlan.map(step => step.kind), ['call', 'decision', 'decision', 'call', 'return']);
assert.equal(authPlan[0].index, 2);
assert.equal(authPlan[2].condition, 'passwordMatches');
assert.equal(authPlan[2].whenFalse[0].kind, 'throw');
assert.equal(authPlan[3].index, 5);
const steps = buildSequence(orderedSnapshot,indexSymbols(orderedSnapshot),'Ordered','run').steps;
const sqlStep = steps.findIndex(s => s.to === 'table::ORDERS');
const errorStep = steps.findIndex(s => s.kind === 'error');
const callStep = steps.findIndex(s => s.label.includes('afterQuery'));
assert.ok(sqlStep < errorStep && errorStep < callStep, 'Known source lines must govern static ordering');
assert.equal(steps[errorStep].to,'Ordered','Exception propagation to the caller is not established');
assert.match(steps.find(s => s.to === 'table::UNKNOWN').detail,/não identificada/);
assert.match(steps.at(-1).label,/declarado/);
console.log('Exploration regression checks passed (call identity, unresolved calls, structural fallback, ambiguity, entrypoint reachability, inheritance, cycles).');
const statusEnum = {...symbol('Status',[]),kind:'Enum',fields:[{name:'ATIVO',fieldType:'enum_constant'},{name:'INATIVO',fieldType:'enum_constant'}]};
const dto = symbol('Request',[],[{name:'status',fieldType:'Status',required:false,maxLength:null}]);
const enumSnapshot = {...snapshot,symbols:[dto,statusEnum]};
const enumField = buildFieldTree(indexSymbols(enumSnapshot),dto)[0];
assert.deepEqual(enumField.enumDeclaredValues,['ATIVO','INATIVO']);
assert.deepEqual(enumField.children, [], 'Enum constants are values of the parent field, not nested fields');
const foreignEnum = {...statusEnum,packageName:'foreign'};
assert.equal(buildFieldTree(indexSymbols({...enumSnapshot,symbols:[dto,foreignEnum]}),dto)[0].enumDeclaredValues,undefined,'A matching name outside the declared context must not be reported as an enum contract');
const directEdge = {sourceId:'Root',targetId:'Worker',sourceMethod:'run',targetMethod:'execute',edgeKind:'CALLS',runtimeDependent:false};
const occurrence = {sourceSymbolId:'Root',sourceMethod:'run',line:3,targetName:'execute',resolutionState:'resolved_statically',candidateSymbolIds:['Worker'],candidateCallableIds:[]};
const indexedSnapshot = {...snapshot,edges:[directEdge],occurrences:[occurrence]};
const cachedIndex = indexSymbols(indexedSnapshot);
assert.equal(indexSymbols(indexedSnapshot),cachedIndex,'An immutable snapshot should reuse its indexes');
assert.equal(resolveCallTarget(indexedSnapshot,cachedIndex,root,root.methods[0],root.methods[0].calls[0]),directEdge,'Indexed occurrences must retain call-site resolution');
assert.notEqual(indexSymbols({...indexedSnapshot}),cachedIndex,'A replacement snapshot must get new indexes');
const complexRaw = '@io.swagger.v3.oas.annotations.parameters.RequestBody(content = @Content(examples = @ExampleObject(value = "example"))) @org.springframework.web.bind.annotation.RequestBody LoginRequest request';
const requestDto = {...symbol('LoginRequest',[]),packageName:'test'};
const annotatedMethod = {...method('login'),httpMethod:'POST',routePath:'/login',parameters:[complexRaw],typedParameters:[{name:'request',paramType:'LoginRequest',annotations:['@org.springframework.web.bind.annotation.RequestBody'],raw:complexRaw}]};
const annotatedController = {...symbol('LoginController',[annotatedMethod]),packageName:'test'};
const annotatedSnapshot = {...snapshot,symbols:[annotatedController,requestDto],edges:[]};
const entry = listEntryPoints(annotatedSnapshot,indexSymbols(annotatedSnapshot))[0];
assert.equal(entry.bodyParam.type,'LoginRequest');
assert.equal(entry.bodyParam.name,'request');
assert.equal(entry.bodySymbol.id,'LoginRequest','Fully-qualified nested annotations must not hide the request DTO');
const multipleRoutes = {...annotatedMethod,httpMethods:['POST','PUT'],routePaths:['/login','/login/alternative']};
const multipleRoutesSnapshot = {...annotatedSnapshot,symbols:[{...annotatedController,methods:[multipleRoutes]},requestDto]};
assert.match(listEntryPoints(multipleRoutesSnapshot,indexSymbols(multipleRoutesSnapshot))[0].title,/\/login\/alternative/,'Alternative paths must be visible and searchable');
assert.match(listEntryPoints(multipleRoutesSnapshot,indexSymbols(multipleRoutesSnapshot))[0].title,/POST \| PUT/,'All HTTP methods must be visible');
const overloadController = {...annotatedController,methods:[{...annotatedMethod,id:'login(String)'},{...annotatedMethod,id:'login(LoginRequest)',routePath:'/login/full'}]};
const overloadSnapshot = {...annotatedSnapshot,symbols:[overloadController,requestDto]};
assert.equal(new Set(listEntryPoints(overloadSnapshot,indexSymbols(overloadSnapshot)).map(item => item.key)).size,2,'Overloaded endpoints must have distinct identities in listings');
const overloadIndex = indexSymbols(overloadSnapshot);
assert.equal(buildFlowTree(overloadSnapshot,overloadIndex,overloadController.id,'login(LoginRequest)').method.routePath,'/login/full','Flow must start at the selected overload');
assert.equal(buildSequence(overloadSnapshot,overloadIndex,overloadController.id,'login(LoginRequest)').rootMethod.routePath,'/login/full','Sequence must start at the selected overload');
assert.equal(buildFlowTree(overloadSnapshot,overloadIndex,overloadController.id,'login').method,null,'A name without a signature cannot select an arbitrary overload');
const overloadTarget = {...worker,methods:[{...method('execute'),id:'execute(String)'},{...method('execute'),id:'execute(int)'}]};
const overloadEdge = {...directEdge,targetCallableId:'execute(int)'};
const overloadCallSnapshot = {...indexedSnapshot,symbols:[root,overloadTarget],edges:[overloadEdge],occurrences:[{...occurrence,candidateCallableIds:['execute(int)']}]};
assert.equal(buildFlowTree(overloadCallSnapshot,indexSymbols(overloadCallSnapshot),'Root','run').children[0].method.id,'execute(int)','Resolved edges must expand the specific target overload');
const overloadedCaller = {...root,methods:[{...root.methods[0],id:'run(String)'},{...root.methods[0],id:'run(int)'}]};
const otherOverloadOccurrence = {...occurrence,sourceCallableId:'run(int)'};
const otherOverloadEdge = {...directEdge,sourceCallableId:'run(int)'};
const wrongSourceSnapshot = {...snapshot,symbols:[overloadedCaller,worker],edges:[otherOverloadEdge],occurrences:[otherOverloadOccurrence]};
assert.equal(resolveCallTarget(wrongSourceSnapshot,indexSymbols(wrongSourceSnapshot),overloadedCaller,overloadedCaller.methods[0],overloadedCaller.methods[0].calls[0]),null,'An occurrence from another overload must not resolve this call');
const entryA = {...root.methods[0],id:'run(String)',routePath:'/a'};
const entryB = {...root.methods[0],id:'run(int)',routePath:'/b',calls:[]};
const overloadedEntry = {...root,methods:[entryA,entryB]};
const specificEdge = {...directEdge,sourceCallableId:entryA.id,targetCallableId:worker.methods[0].id};
const specificOccurrence = {...occurrence,sourceCallableId:entryA.id,candidateCallableIds:[worker.methods[0].id]};
const specificSnapshot = {...snapshot,symbols:[overloadedEntry,worker],edges:[specificEdge],occurrences:[specificOccurrence]};
assert.deepEqual(getEndpointsUsingSymbol(specificSnapshot,indexSymbols(specificSnapshot),'Worker').map(ep=>ep.method.id),['run(String)'],'Reverse navigation must not attribute a call to another overload');
assert.equal(parseParam('@org.springframework.web.bind.annotation.CookieValue("sid") String sid', {name:'sid',paramType:'String',annotations:['@org.springframework.web.bind.annotation.CookieValue("sid")'],raw:''}).source,'cookie');
assert.equal(parseParam('@Schema(description="PathVariable") LoginRequest request', {name:'request',paramType:'LoginRequest',annotations:['@Schema(description="PathVariable")'],raw:''}).source,'body','Text inside an annotation must not be interpreted as another annotation');
