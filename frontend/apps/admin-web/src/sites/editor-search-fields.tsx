import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { SiteImageField, assetIdFromImageRef, imageRefForAsset } from "./site-image-field";

export function EditorSearchFields({ siteId, permissions, disabled, title, description, image, onChange }: {
  siteId: number;
  permissions: readonly string[];
  disabled: boolean;
  title: string;
  description: string;
  image: string;
  onChange: (field: "meta_title" | "meta_description" | "og_image_ref", value: string) => void;
}) {
  const assetId = assetIdFromImageRef(image, siteId);
  return (
    <Box sx={{ display: "grid", gap: 2, minWidth: 0 }}>
      <Typography variant="subtitle2" component="h2">Search and social sharing</Typography>
      <TextField label="SEO title" value={title} disabled={disabled} inputProps={{ maxLength: 120 }}
        onChange={event => onChange("meta_title", event.target.value)}
        helperText={`Leave blank to use the title above (${title.length}/120).`} />
      <TextField label="Meta description" value={description} disabled={disabled} multiline minRows={2}
        inputProps={{ maxLength: 300 }} onChange={event => onChange("meta_description", event.target.value)}
        helperText={`Summarize this content for search results (${description.length}/300).`} />
      {image && !assetId && <Box>
        <Typography variant="body2">An existing sharing image is saved.</Typography>
        <Button disabled={disabled} onClick={() => onChange("og_image_ref", "")}>Remove sharing image</Button>
      </Box>}
      {permissions.includes("content.media.view") && (
        <SiteImageField siteId={siteId} label="Social sharing image" optional editAltText={false}
          canUpload={permissions.includes("content.media.upload")} disabled={disabled}
          value={{ assetId, alt: "" }} helperText="Optional image for links shared on social media."
          onChange={next => onChange("og_image_ref", next.assetId ? imageRefForAsset(siteId, next.assetId) : "")} />
      )}
    </Box>
  );
}
