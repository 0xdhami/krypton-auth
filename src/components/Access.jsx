import { useState } from 'react'
import { Eye, EyeOff } from '../icons'

export function PasswordField({ label = 'Password', ...props }) {
  const [visible, setVisible] = useState(false)
  return <div className="field password-field">
    <label>{label}
      <input {...props} type={visible ? 'text' : 'password'} spellCheck={false} className="control" />
    </label>
    <button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'}
      onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
  </div>
}
