// 只接受应用模板生成且已转义的 HTML。节点按同级键复用。
function key(node){
  return node.nodeType===1?(node.id||node.dataset.key||''):'';
}
function patch(node,next){
  if(node.nodeType!==1){
    if(node.nodeValue!==next.nodeValue)node.nodeValue=next.nodeValue;
    return;
  }
  if(node.dataset.mathReady==='true'&&node.dataset.tex===next.dataset.tex&&node.dataset.tex)return;
  const focused=node===node.ownerDocument.activeElement;
  const detail=node.tagName==='DETAILS',opened=detail&&node.open;
  for(const attr of [...node.attributes])if(!next.hasAttribute(attr.name)&&!(focused&&attr.name==='value'))node.removeAttribute(attr.name);
  for(const attr of next.attributes)if(node.getAttribute(attr.name)!==attr.value&&!(focused&&attr.name==='value'))node.setAttribute(attr.name,attr.value);
  if(detail)node.open=opened;
  if(focused&&node.matches('input,textarea,select,[contenteditable]'))return;
  if(node.tagName==='INPUT'){node.checked=next.checked;node.value=next.value;}
  if(node.tagName==='TEXTAREA')node.value=next.value;
  children(node,next);
  if(node.tagName==='SELECT')node.selectedIndex=next.selectedIndex;
}
function children(parent,source){
  const byKey=new Map();
  for(const child of parent.children)if(key(child))byKey.set(key(child),child);
  let cursor=parent.firstChild;
  for(const next of [...source.childNodes]){
    const k=key(next);
    let current=k?byKey.get(k):!key(cursor||{})?cursor:null;
    if(!current||current.nodeName!==next.nodeName||current.namespaceURI!==next.namespaceURI){
      current=next.cloneNode(true);parent.insertBefore(current,cursor);
    }else{
      if(cursor!==current)parent.insertBefore(current,cursor);
      patch(current,next);
    }
    byKey.delete(k);cursor=current.nextSibling;
  }
  while(cursor){const rest=cursor.nextSibling;cursor.remove();cursor=rest;}
}
export function morph(root,html){
  const template=root.ownerDocument.createElement('template');
  template.innerHTML=html;
  const active=root.ownerDocument.activeElement;
  const restore=active&&root.contains(active);
  const selection=restore&&typeof active.selectionStart==='number'?[active.selectionStart,active.selectionEnd,active.selectionDirection]:null;
  children(root,template.content);
  if(restore&&root.contains(active)){
    if(root.ownerDocument.activeElement!==active)active.focus({preventScroll:true});
    if(selection)active.setSelectionRange(...selection);
  }
}
