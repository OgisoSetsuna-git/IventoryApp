
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('appduakrzait3b5_avatars_images', 'appduakrzait3b5_avatars_images', true, 2097152, '{image/jpeg,image/png}')
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'auth_upload_avatars' AND tablename = 'objects'
  ) THEN
    EXECUTE 'CREATE POLICY auth_upload_avatars ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''appduakrzait3b5_avatars_images'')';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'auth_update_avatars' AND tablename = 'objects'
  ) THEN
    EXECUTE 'CREATE POLICY auth_update_avatars ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = ''appduakrzait3b5_avatars_images'')';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'public_read_avatars' AND tablename = 'objects'
  ) THEN
    EXECUTE 'CREATE POLICY public_read_avatars ON storage.objects FOR SELECT TO public USING (bucket_id = ''appduakrzait3b5_avatars_images'')';
  END IF;
END $$;
