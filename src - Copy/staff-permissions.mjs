/** Staff authorization for public Discord panel controls.
 * This is never based on whether the shared Settings button is visible.
 */
const ADMINISTRATOR=1n<<3n;
const MANAGE_GUILD=1n<<5n;
const MANAGE_MESSAGES=1n<<13n;
export function isRadioStaff({userId,ownerId,permissions=0n,roleIds=[],staffRoleIds=[]}={}){
  if(userId&&ownerId&&String(userId)===String(ownerId))return true;
  let bits=0n;
  try{bits=BigInt(permissions??0);}catch{return false;}
  if(Boolean(bits&(ADMINISTRATOR|MANAGE_GUILD|MANAGE_MESSAGES)))return true;
  return roleIds.some(id=>staffRoleIds.includes(String(id)));
}
