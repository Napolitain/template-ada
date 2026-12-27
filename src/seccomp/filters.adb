with Interfaces.C;
with System;

package body Filters is
    pragma Linker_Options ("-lseccomp");

    package C renames Interfaces.C;
    use type C.int, System.Address;

    Allow : constant := 16#7FFF_0000#;
    Deny  : constant := 16#0005_0001#; --  SCMP_ACT_ERRNO (EPERM)

    function Init (Action : C.unsigned) return System.Address
    with Import, Convention => C, External_Name => "seccomp_init", Global => null;

    function Resolve (Name : String) return C.int
    with Import, Convention => C, External_Name => "seccomp_syscall_resolve_name", Global => null;

    function Rule
        (Context : System.Address;
         Action  : C.unsigned;
         Number  : C.int;
         Count   : C.unsigned;
         Args    : System.Address) return C.int
    with Import, Convention => C, External_Name => "seccomp_rule_add_array", Global => null;

    function Load (Context : System.Address) return C.int
    with Import, Convention => C, External_Name => "seccomp_load", Global => null;

    procedure Release (Context : System.Address)
    with
        Import,
        Convention    => C,
        External_Name => "seccomp_release",
        Global        => null,
        Always_Terminates;

    procedure Install (Result : out Integer) is
        Context : constant System.Address := Init (Allow);
        Code    : C.int := 0;

        procedure Block (Name : String) with Pre => Name'First = 1 and then Name'Last in 1 .. 64 is
            Number : constant C.int := Resolve (Name & ASCII.NUL);
        begin
            if Code = 0 then
                if Number = -1 then
                    Code := -1;
                else
                    Code := Rule (Context, Deny, Number, 0, System.Null_Address);
                end if;
            end if;
        end Block;
    begin
        Result := -1;
        if Context = System.Null_Address then
            return;
        end if;
        Block ("ptrace");
        Block ("bpf");
        Block ("perf_event_open");
        Block ("process_vm_readv");
        Block ("process_vm_writev");
        Block ("pidfd_getfd");
        Block ("socket");
        Block ("socketpair");
        Block ("connect");
        Block ("io_uring_setup");
        Block ("execve");
        Block ("execveat");
        if Code = 0 and then Load (Context) = 0 then
            Result := 1;
        end if;
        Release (Context);
    end Install;
end Filters;
