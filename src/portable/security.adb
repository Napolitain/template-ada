package body Security is
    procedure Apply (Result : out Status) is
    begin
        Result := (others => 0);
    end Apply;
    procedure Report (Result : Status) is null;
end Security;
