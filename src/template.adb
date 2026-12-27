with Ada.Text_IO;
with Greet;
with Security;

procedure Template is
    Status : Security.Status;
begin
    Security.Apply (Status);
    Security.Report (Status);
    Ada.Text_IO.Put_Line (Greet.Message ("world"));
end Template;
