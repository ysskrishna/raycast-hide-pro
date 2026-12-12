// Hand-written fixture shaped like Raycast's minified backend bundle.
// Identifiers are short and meaningless on purpose, as in the real bundle.
var Pm={macos:`production`},Pw={windows:`production`},Ii=`internal`,Ij=Ii,Ty;
function Dm(e){return e}function z(e){return{actions(){return this},...e}}function Tm(e){return e}function Ap(e){return e.macos}function Lh(e,t,n){return{title:e,path:t,...n}}
var aiExt=Dm({key:`ai`,title:`AI`,commands:{openAiChat:z({title:`AI Chat`,type:`view-command`}).actions([]),openQuickAi:z({title:`Quick AI`,type:`view-command`,proFeature:`quick-ai`}),showUsage:z({title:`Show Usage`,availability:Ty.usage}),internalTool:z({title:`Internal Tool`,availability:Ij}),chatAiExtension:z({title:`Ask AI Chat`,type:`ai-extension-command`,availability:Ij}),webAiExtension:z({title:`Ask Web`,subtitle:`@web`,type:`ai-extension-command`,availability:{macos:`production`,windows:`internal`}})},dynamicCommands:{chat:Tm({title:({payload:e})=>e.title})}});
var notesExt=Dm({key:`notes`,title:`Notes`,commands:{open:z({title:`Open Notes`,availability:void 0}),create:z({title:`Create Note`}),createDaily:z({title:`Create Daily Note`})}});
var prefsExt=Dm({key:`preferences`,title:Ap({macos:`System Settings`,windows:`Windows Settings`}),commands:{open:z({title:`Open Settings`}),finish:z({title:`Finish`,ephemeral:!0,visibility:!1}),quickTranslate:z({title:e=>`Translate to ${e.payload.label}`,proFeature:`translator`}),freeA:z({title:`Free A`,proFeature:void 0}),freeB:z({title:`Free B`,proFeature:null}),freeC:z({title:`Free C`,proFeature:!1}),maybe:z({title:`Maybe Pro`,proFeature:Ty.feature})}});
var runExt=Dm({key:`windows-run`,title:`Run`,availability:Pw,commands:{run:z({title:`Run`})}});
var contactsExt=Dm({key:`contacts`,title:`Contacts`,availability:Pm,commands:{search:z({title:`Search Contacts`,type:`view-command`})}});
var nudgeExt=Dm({key:`trial-nudges`,title:`Trial Nudges`,isHiddenFromSettings:!0,commands:{nudge:z({title:`Nudge`,proFeature:`ai`})}});
var debugExt=Dm({key:`raycast-debug`,title:`Debug`,availability:`internal`,commands:{test:Lh(`Test`,`/test`,{availability:`development`})}});
Ty=Object.fromEntries([[`usage`,`production`]]);
export{aiExt,notesExt,prefsExt,runExt,contactsExt,nudgeExt,debugExt};
