// CampaignImagePicker — publisher thumbnail picker (0028): choose,
// preview, replace, remove. Controlled: file = newly picked file,
// currentUrl = already-saved image, removed = saved image cleared.
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react'
import { Icon3D } from './ui'

export interface CampaignImageState {
  file: File | null
  removed: boolean
}

export function CampaignImagePicker({
  currentUrl,
  state,
  onChange,
  label = 'Campaign image (optional)',
}: {
  currentUrl?: string | null
  state: CampaignImageState
  onChange: (next: CampaignImageState) => void
  label?: string
}) {
  const preview = state.file
    ? URL.createObjectURL(state.file)
    : state.removed
      ? null
      : currentUrl ?? null
  return (
    <div className="vc-image-picker">
      <div className="vc-image-picker-head">
        <Icon3D icon={ImagePlus} tone="violet" size="sm" />
        <span>
          <strong>{label}</strong>
          <small>Workers see it on the card &amp; description</small>
        </span>
      </div>
      {preview ? (
        <div className="vc-image-preview">
          <img src={preview} alt="Campaign image preview" />
          <div className="vc-image-preview-actions">
            <label className="btn btn-ghost btn-sm vc-image-btn">
              <RefreshCw size={14} className="inline-ico" /> Replace
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null
                  if (f) onChange({ file: f, removed: false })
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-ghost btn-sm vc-image-btn"
              onClick={() => onChange({ file: null, removed: true })}
            >
              <Trash2 size={14} className="inline-ico" /> Remove
            </button>
          </div>
        </div>
      ) : (
        <label className="vc-image-drop">
          <ImagePlus size={26} strokeWidth={2.2} />
          <span>Add image</span>
          <small>Thumbnail / screenshot — compressed automatically</small>
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null
              if (f) onChange({ file: f, removed: false })
              e.target.value = ''
            }}
          />
        </label>
      )}
    </div>
  )
}
