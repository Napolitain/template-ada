package Security is
    type Status is record
        ABI, Landlock, Seccomp : Integer;
    end record;

    --  Call once before starting workers. Each layer reports 1 for installed,
    --  0 for disabled and a negative value on failure.
    procedure Apply (Result : out Status);
    procedure Report (Result : Status);
end Security;
